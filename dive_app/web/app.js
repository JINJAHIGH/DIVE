"use strict";
const $=s=>document.querySelector(s), body=document.body, bridge=window.chrome.webview;
let init,prefs,seq=0,page="",timer,active=0,back=[],forward=[];
const requests=new Map(),pages={},nav={},replay={},histories={};
const names={extract:["ファイル抽出","file-lines"],sql:["SQL","database"],compare:["比較","clone"],search:["検索","magnifying-glass"],git:["Git","code-branch"]};
const motion=()=>prefs?.アニメーション&&!matchMedia("(prefers-reduced-motion: reduce)").matches;
function animate(el,frames,duration=240){
  if(motion())el.animate(frames,{duration,easing:"cubic-bezier(.18,.78,.18,1)"});
}
function enter(el){animate(el,[{transform:"translateY(6px)",opacity:0},{transform:"none",opacity:1}])}
const sessionLog=[],logCategories=["アプリ","抽出","比較","検索","Git","SQL","設定"];
function status(text,error=false){
  $("#status").textContent=text;
  const category=$(".hub[open]")?"設定":({extract:"抽出",compare:"比較",search:"検索",git:"Git",sql:"SQL"})[page]||"アプリ";
  sessionLog.push({category,line:new Date().toLocaleTimeString()+" ["+category+"] "+(error?"ERROR ":"")+text});
  if(sessionLog.length>1000)sessionLog.shift();
  if($(".logText"))document.dispatchEvent(new Event("logChanged"))
}
function toast(text,error=false){
  if(document.hidden)post("notify",{text:String(text).slice(0,240)});
  status(text,error);const el=$("#toast");if($("dialog[open]"))$("dialog[open]:last-of-type")?.append(el);else body.append(el);clearTimeout(timer);el.hidden=false;el.textContent=text;el.classList.toggle("error",error);
  timer=setTimeout(()=>el.hidden=true,error?8500:3400);
}
function fail(e){toast(e.message||String(e),true)}
window.addEventListener("unhandledrejection",e=>fail(e.reason));
window.addEventListener("error",e=>fail(e.error||e.message));
function post(op,data={}){bridge.postMessage({op,id:0,...data})}
function call(op,data={},files){
  const id=++seq;
  return new Promise((resolve,reject)=>{
    requests.set(id,{resolve,reject});
    if(files)bridge.postMessageWithAdditionalObjects({id,op,...data},files);
    else bridge.postMessage({id,op,...data});
  });
}
let askingRestart=false;
async function fromTray(key){
  if(key==="restart"){
    if(askingRestart)return;
    if(active)return toast("処理が終わってから再起動してください。");
    askingRestart=true;
    try{
      if(await confirmAction("再起動","DIVEを再起動しますか？未保存の内容は失われます。"))post("restart")
    }finally{askingRestart=false}
    return
  }
  const dialog=$("dialog[open]");
  if(dialog){
    if(key==="settings"&&dialog.classList.contains("hub"))return;
    return toast("開いているダイアログを閉じてから操作してください。")
  }
  if(key==="settings")settings();
  else if(key==="extract"||key==="compare"){
    openPage(key);pages[key].firstChild.show(0)
  }
}
bridge.addEventListener("message",({data})=>{
  if(data.trayPage){fromTray(data.trayPage).catch(fail);return}
  if(data.progress){status(data.progress);return}
  const item=requests.get(data.id);if(!item)return;
  requests.delete(data.id);if(data.error)item.reject(Error(data.error));else item.resolve(data.result)
});
async function run(label,fn){
  if(active){toast("処理の完了をお待ちください。");return}
  active++;body.classList.add("busy");$(".cancel").hidden=!["抽出","比較","検索","SQL処理"].includes(label);status(label+"…");
  try{const notice=await fn();toast(notice||label+"が完了しました。",!!notice)}
  finally{active--;body.classList.remove("busy")}
}
function el(tag,cls="",...children){
  const node=document.createElement(tag);node.className=cls;
  node.append(...children.filter(n=>n!==undefined&&n!==null&&n!==false));return node;
}
const row=(...c)=>el("div","row",...c),end=(...c)=>el("div","row end",...c),space=()=>el("div","fill"),
  stack=(...c)=>el("div","stack",...c),card=(...c)=>el("div","card",...c),title=t=>el("h2","",t),
  muted=t=>el("div","muted",t),code=t=>el("pre","scroll",t),split=(...c)=>el("div","split",...c);
function btn(text,action,cls=""){
  const b=el("button",cls,text);b.onclick=async e=>{
    if(b.disabled)return;
    if(b.dataset.pending)return;
    b.dataset.pending="1";
    try{await action(e)}catch(err){fail(err)}finally{delete b.dataset.pending}
  };return b
}
const primary=(t,f)=>btn(t,f,"primary");
function icon(key){
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.dataset.icon=key;svg.setAttribute("aria-hidden","true");draw(svg);return svg;
}
function draw(svg){
  const key=svg.dataset.icon,theme=prefs.外観;
  if(key==="dive"){
    svg.setAttribute("viewBox","0 0 32 32");
    svg.replaceChildren($("#logo path").cloneNode(true));
    return;
  }
  if(svg.closest("#sidebar")&&init.sidebar[key]){
    if(["xp","win7"].includes(theme)&&init.classic[key]){
      const id="rail"+(++seq),colors={...init.colors};
      if(theme==="win7")Object.assign(colors,{blue:["#b0f0ff","#0662bb"],green:["#ddff9d","#00954c"],steel:["#ffffff","#51677d"],paper:["#ffffff","#a6d8ef"]});
      const defs=Object.entries(colors).map(([k,[a,b]])=>{
        const gloss=theme==="win7"&&["steel","blue"].includes(k)?'<stop offset=".48" stop-color="#76b7e2"/><stop offset=".52" stop-color="'+b+'"/>':"";
        return '<linearGradient id="'+id+k+'" x2="0" y2="1"><stop stop-color="'+a+'"/>'+gloss+'<stop offset="1" stop-color="'+b+'"/></linearGradient>'
      }).join("");
      svg.setAttribute("viewBox","0 0 32 32");svg.innerHTML="<defs>"+defs+"</defs>"+init.classic[key].replaceAll("url(#","url(#"+id);
    }else{
      svg.setAttribute("viewBox","0 0 20 20");svg.innerHTML=init.sidebar[key];
      svg.firstChild.setAttribute("width",20);svg.firstChild.setAttribute("height",20)
    }
    return
  }
  if(!svg.dataset.tab&&["xp","win7"].includes(theme)&&init.classic[key]){
    const id="paint"+(++seq);
    const colors={...init.colors};
    if(theme==="win7")Object.assign(colors,{blue:["#def8ff","#1269b9"],green:["#daffad","#009550"],paper:["#fff","#b3d5ef"]});
    const defs=Object.entries(colors).map(([k,[a,b]])=>'<linearGradient id="'+id+k+'" x2="0" y2="1"><stop stop-color="'+a+'"/><stop offset=".46" stop-color="'+a+'"/><stop offset=".52" stop-color="'+b+'" stop-opacity=".73"/><stop offset="1" stop-color="'+b+'"/></linearGradient>').join("");
    svg.setAttribute("viewBox","-1 -1 34 34");
    svg.innerHTML="<defs>"+defs+"</defs>"+init.classic[key].replaceAll("url(#","url(#"+id);
  }else{
    const [,w,h,path]=init.icons[key]||init.icons["circle-question"];
    svg.setAttribute("viewBox","0 0 "+w+" "+h);svg.innerHTML='<path d="'+path+'"/>';
  }
}
function ib(key,label,fn){const b=btn(icon(key),fn,"ghost");b.title=label;b.setAttribute("aria-label",label);return b}
function input(hint="",v="",area=false){
  const x=el(area?"textarea":"input","fill");x.placeholder=hint;x.value=v;x.setAttribute("aria-label",hint);x.spellcheck=false;return x
}
function check(name,v=false){
  const x=el("input");x.type="checkbox";x.checked=v;
  const l=el("label","",x,name);l.box=x;return l
}
function select(items,value){
  const node=el("select");for(const s of items)node.add(new Option(s,s));
  if(value!=null)node.value=value;return node
}
function track(group,b){
  if(!b)return;
  const t=group.firstChild;
  t.style.transform="translate("+b.offsetLeft+"px,"+b.offsetTop+"px)";
  if(group.tagName!=="NAV"){t.style.width=b.offsetWidth+"px";t.style.height=b.offsetHeight+"px"}
  for(const n of group.querySelectorAll("button")){n.classList.toggle("active",n===b);n.setAttribute("aria-pressed",n===b)}
}
function tabs(...labels){
  const bar=el("div","bar",el("i","track")),nodes=labels.map(()=>el("div","tabpanel")),root=el("div","tabs",bar,...nodes);
  root.show=i=>{
    nodes.forEach((n,j)=>n.hidden=i!==j);track(bar,bar.children[i+1]);enter(nodes[i]);root.index=i;
    nodes[i].onshow?.();
  };
  labels.forEach((label,i)=>bar.append(btn(label,()=>root.show(i))));
  new ResizeObserver(()=>track(bar,bar.children[root.index+1])).observe(bar);
  root.panels=nodes;root.show(0);return root;
}
function modal(label,content,actions=[]){
  const dlg=el("dialog"),close=()=>dlg.close();
  dlg.append(stack(row(title(label),space(),ib("xmark","閉じる",close)),content,end(...actions)));
  dlg.onclose=()=>{if(dlg.querySelector("#toast"))body.append($("#toast"));dlg.remove()};body.append(dlg);dlg.showModal();return dlg
}
function confirmAction(label,text,required){
  return new Promise(resolve=>{
    const field=input("表示名を入力"),content=stack(code(text));
    if(required)content.append(muted("実行先の表示名を入力してください　"+required),field);
    const ok=primary(label,()=>{dlg.returnValue="ok";dlg.close()});
    if(required){ok.disabled=true;field.oninput=()=>ok.disabled=field.value!==required}
    const dlg=modal(label,content,[btn("キャンセル",()=>dlg.close()),ok]);
    dlg.addEventListener("close",()=>resolve(dlg.returnValue==="ok"))
  })
}
function pathCard(label,multi=false,hint="ファイルまたはフォルダをドロップ、またはパスを入力",folders=true){
  const box=input(hint,"",true);
  function add(value){if(!value)return;box.value=multi&&box.value.trim()?box.value.trim()+"\n"+value:value.split("\n").slice(0,multi?undefined:1).join("\n");box.dispatchEvent(new Event("input"))}
  const pick=async mode=>add(await call("pick",{mode}));
  const root=card(row(title(label),space(),btn("ファイルを追加…",()=>pick(multi?"files":"file")),folders&&btn("フォルダを追加…",()=>pick("folder"))),box);
  root.box=box;root.ondragover=e=>{e.preventDefault();box.classList.add("drop")};root.ondragleave=()=>box.classList.remove("drop");
  root.ondrop=async e=>{e.preventDefault();box.classList.remove("drop");if(e.dataTransfer.files.length)add(await call("drop",{},Array.from(e.dataTransfer.files)))};
  return root
}
function columns(headers,rows,format=r=>r){
  const table=el("table"),head=el("thead","",el("tr","",...headers.map(h=>el("th","",h)))),tbody=el("tbody");
  table.append(head,tbody);
  const outer=el("div","scroll",table);
  let count=0,start=0;
  function more(){
    for(let end=Math.min(count+300,rows.length);count<end;count++){
      const r=format(rows[count]);const tr=el("tr",r.cls||"",...r.map(v=>el("td","",v instanceof Node?v:typeof v==="object"?JSON.stringify(v):String(v??""))));
      tr.dataset.row=count;tbody.append(tr);
    }
  }
  outer.reveal=i=>{
    if(i<0||i>=rows.length)return;
    if(i<start||i>count+300){
      tbody.replaceChildren();count=start=Math.max(0,i-100);
    }
    while(count<=i)more();
    const tr=tbody.children[i-start];tr.scrollIntoView({block:"center"});
    animate(tr,[{outline:"2px solid var(--a)"},{outline:"2px solid transparent"}],1400)
  };
  more();
  outer.onscroll=()=>{
    if(outer.scrollHeight-outer.scrollTop-outer.clientHeight<100&&count<rows.length){
      more();
      if(count-start>900){
        const offset=tbody.children[300].offsetTop-tbody.children[0].offsetTop,top=outer.scrollTop;
        for(let i=0;i<300;i++)tbody.firstChild.remove();
        start+=300;outer.scrollTop=top-offset
      }
    }else if(start>0&&outer.scrollTop<60){
      const anchor=tbody.firstChild,top=outer.scrollTop,old=anchor.offsetTop;
      start=Math.max(0,start-300);count=start;tbody.replaceChildren();more();more();more();
      outer.scrollTop=top+tbody.children[Number(anchor.dataset.row)-start].offsetTop-old
    }
  };
  return outer
}
function picker(items,onpick){
  const list=el("div","list"),filter=input("絞り込み");
  let current;
  function fill(){
    list.replaceChildren();
    items.forEach((text,i)=>{
      if(!text.toLowerCase().includes(filter.value.toLowerCase()))return;
      const b=btn(text,()=>{current?.classList.remove("active");current=b;b.classList.add("active");return onpick(i)},"ghost");
      b.title=text;list.append(b)
    });
  }
  filter.oninput=fill;fill();list.firstChild?.click();return stack(filter,list);
}
function viewer(raw){
  const text=typeof raw==="string"?raw:JSON.stringify(raw,null,2);
  const filter=input("行を検索"),area=code(text);
  filter.oninput=()=>{area.textContent=filter.value?text.split("\n").filter(s=>s.toLowerCase().includes(filter.value.toLowerCase())).join("\n"):text};
  return stack(row(filter,ib("copy","コピー",()=>call("clipboard",{text:area.textContent}))),area)
}
function diffTable(rows,name="差分",annotate){
  const changes=check("差分のみ",rows.some(r=>r[0]==="項目")?prefs.表の差分のみ:prefs.コードの差分のみ),filter=input("差分を検索"),out=stack();
  const count=muted(""),button=btn("選択範囲にコメント",()=>annotate(selection));
  let selection=null,notes=[],current=-1,visible=[],spans=[],generation=0;
  const lang=select(["自動",...init.languages]);
  async function color(){
    const tick=++generation;
    if(lang.selectedIndex===0&&(rows.length>3000||rows.some(r=>r[3].length>50000))){spans=[];fill();return}
    const data=await call("syntax",{name,rows,language:lang.selectedIndex?lang.value:""});
    if(tick!==generation)return;
    spans=data.spans;lang.title=data.language;fill()
  }
  lang.onchange=color;
  button.disabled=true;
  function selectRange(){
    const sel=getSelection();
    if(!sel.rangeCount||sel.isCollapsed)return;
    const range=sel.getRangeAt(0);
    function point(node,offset){
      const cell=(node.nodeType===1?node:node.parentElement).closest("[data-line]");
      if(!cell||!out.contains(cell))return null;
      const prefix=document.createRange();prefix.selectNodeContents(cell);prefix.setEnd(node,offset);
      return [+cell.dataset.line,Array.from(prefix.toString()).length]
    }
    const a=point(range.startContainer,range.startOffset),b=point(range.endContainer,range.endOffset);
    selection=null;
    if(a&&b&&b[0]-a[0]===visible.indexOf(b[0])-visible.indexOf(a[0])&&(a[0]!==b[0]||b[1]>a[1])){
      selection={side:"diff",line:a[0],start_column:a[1],end_line:b[0],end_column:b[1]};
    }
    button.disabled=!selection;
    if(!selection)toast("省略のない連続した範囲を選択してください。")
  }
  if(annotate){out.onmouseup=selectRange;out.onkeyup=selectRange}
  function renderLine(n){
    const [state,l,r,s]=rows[n-1],cell=el("span","diffText",s);
    cell.dataset.line=n;
    if(spans[n-1]?.length){
      const chars=Array.from(s);let at=0;cell.replaceChildren();
      for(const [a,b,type] of spans[n-1]){
        const part=el("span","token",chars.slice(a,b).join(""));
        part.style.setProperty("--light",init.light[type]);part.style.setProperty("--dark",init.dark[type]);
        cell.append(chars.slice(at,a).join(""),part);at=b
      }
      cell.append(chars.slice(at).join(""))
    }
    for(const {pos,note} of notes){
      const no={old:l,new:r,diff:n}[pos.side];
      if(!no||no<pos.line||no>(pos.end_line||pos.line))continue;
      cell.title+=(cell.title?"\n":"")+note.user_id+"　"+note.text;
      const chars=Array.from(s),a=no===pos.line?pos.start_column??0:0,b=no===pos.end_line?pos.end_column:chars.length;
      cell.replaceChildren(chars.slice(0,a).join(""),el("mark","",chars.slice(a,b).join("")||" "),chars.slice(b).join(""))
    }
    return Object.assign([l,r,cell],{cls:state==="削除"?"minus":state==="追加"?"plus":""})
  }
  const map=el("canvas","diffMap");
  map.width=36;map.height=680;map.tabIndex=0;map.title="差分の位置へ移動";
  function navigate(e){
    if(!visible.length)return;
    const fraction=e.offsetY/Math.max(1,map.clientHeight);
    current=Math.min(visible.length-1,Math.max(0,Math.floor(fraction*visible.length)));
    out.firstChild.reveal(current)
  }
  map.onpointerdown=e=>{map.setPointerCapture(e.pointerId);navigate(e)};
  map.onpointermove=e=>{if(map.hasPointerCapture(e.pointerId))navigate(e)};
  map.onkeydown=e=>{if(e.key==="Enter")next()};
  function fill(){
    selection=null;button.disabled=true;current=-1;
    const query=filter.value.toLowerCase();
    visible=rows.flatMap(([state,,,s],i)=>(!changes.box.checked||state!=="同一")&&String(s).toLowerCase().includes(query)?[i+1]:[]);
    count.textContent=visible.length+" 行";
    const grid=columns(["旧","新","内容"],visible,renderLine);grid.classList.add("diff");
    const ctx=map.getContext("2d");
    ctx.clearRect(0,0,map.width,map.height);
    visible.forEach((n,i)=>{
      const [kind,l,r]=rows[n-1],y=i*map.height/visible.length;
      if(kind!=="同一"){
        ctx.fillStyle=kind==="追加"?"#22aa72":kind==="削除"?"#dd6555":"#ce9c23";
        ctx.fillRect(0,y,24,Math.max(3,map.height/visible.length))
      }
      if(notes.some(({pos})=>({old:l,new:r,diff:n})[pos.side]===pos.line)){
        ctx.fillStyle="#dca021";ctx.fillRect(24,y,12,5)
      }
    });
    out.classList.toggle("mapped",visible.length>20);
    out.replaceChildren(visible.length?grid:muted("該当する差分はありません。"));
    if(visible.length>20)out.append(map)
  }
  function next(){
    if(!visible.length)return;
    for(let j=1;j<=visible.length;j++){
      const i=(current+j)%visible.length;
      if(rows[visible[i]-1][0]==="同一")continue;
      current=i;out.firstChild.reveal(i);return
    }
  }
  filter.oninput=changes.box.onchange=fill;fill();
  if(rows.length<=3000)color().catch(fail);
  const root=stack(row(filter,lang,changes,count,btn("次の差分",next),annotate&&button,
    ib("copy","表示内容をコピー",()=>call("clipboard",{text:visible.map(i=>rows[i-1][3]).join("\n")})),
    btn("別窓で表示",()=>call("detach",{title:name,rows,changes:changes.box.checked,dark:body.classList.contains("dark")}))),out);
  root.notes=data=>{notes=data;fill()};
  root.jump=pos=>{
    changes.box.checked=false;filter.value="";fill();
    const i=rows.findIndex((r,j)=>({file:1,diff:j+1,old:r[1],new:r[2]})[pos.side]===pos.line);
    if(i>=0)out.firstChild.reveal(i)
  };
  return root
}
function saveDialog(label,save,full=true){
  const dir=input("保存先フォルダ",prefs.保存先),split=check("種類別にまとめる"),log=check("ログを出力");
  const choose=async()=>{dir.value=await call("pick",{mode:"folder"})||dir.value};
  const open=check("出力後に開く",label.includes("HTML")?prefs.HTMLを開く:full&&prefs.比較フォルダを開く);
  const content=stack(row(dir,btn("参照…",choose)),full&&row(split,log),open);
  dir.ondragover=e=>e.preventDefault();
  dir.ondrop=async e=>{e.preventDefault();dir.value=await call("drop",{},Array.from(e.dataTransfer.files).slice(0,1))||dir.value};
  const dlg=modal(label,content,[primary("保存",()=>run("保存",async()=>{
    const path=await save({output:dir.value,split:split.box.checked,log:log.box.checked});
    dlg.close();
    if(open.box.checked){
      if(/\.html$/i.test(path)||full)await call("openSaved",{path});else await call("folder",{path:dir.value})
    }
    modal("保存しました",code(String(path)),[btn("保存先を開く",()=>call("folder",{path:dir.value}))])
  }))])
}
function historyPanel(key,panel,restore){
  replay[key]=restore;histories[key]=panel;
  panel.onshow=async()=>{
    const rows=await call("history",{page:key});
    panel.replaceChildren(card(row(title("実行履歴"),space(),btn("履歴を消去",async()=>{
      if(await confirmAction("消去","この画面の履歴を消去しますか？")){await call("history",{page:key,record:[]});panel.onshow()}
    })),rows.length?columns(["日時","処理","対象","件数",""],rows.map(r=>[r.time.replace("T"," "),r.mode,r.options.paths,r.count,btn("復元",()=>restore(r.options))])):muted("実行履歴はありません。")))
  }
}
async function remember(page,mode,options,count){
  if(prefs.履歴を保存)await call("history",{page,record:{time:new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,19),mode,status:"完了",count:String(count),options}})
}
function extractPage(){
  const tabsEl=tabs("抽出設定","結果","履歴"),[setup,result,hist]=tabsEl.panels;
  const src=pathCard("対象ファイル・フォルダ"),load=pathCard("過去に抽出した結果を読み込む",false,"抽出HTMLまたは抽出結果フォルダ");
  const sheets=check("シートを含む",prefs.シートを含む),recursive=check("サブフォルダを含む",true);
  const show=async imported=>run(imported?"読み込み":"抽出",async()=>{
    const paths=(imported?load:src).box.value;
    const opts={paths,sheets:sheets.box.checked,recursive:recursive.box.checked,folder:!/\.\w+$/.test(paths)};
    const data=await call(imported?"extractLoad":"extract",opts);
    const file=select(data.files.map(f=>f.name)),area=stack(),save=html=>saveDialog(html?"HTML出力":"全ファイル出力",d=>call("extractSave",{...d,html}),!html);
    let latest=0;
    file.onchange=async()=>{
      const item=file.selectedIndex,token=++latest,files=await call("contents",{item});
      if(token!==latest)return;
      const view=el("div","rv");
      area.replaceChildren(view);
      showExtractedFiles(view,[{name:data.files[item].name,files}]);
      enter(view);
    };await file.onchange();
    const query=input("抽出結果を横断検索"),hits=stack(),word=check("単語"),wildcard=check("ワイルドカード"),exact=check("大小文字");
    const find=async()=>{
      if(!query.value.trim())return;
      const found=await call("findExtract",{query:query.value,word:word.box.checked,wildcard:wildcard.box.checked,caseSensitive:exact.box.checked});
      hits.replaceChildren(muted(found.length+" 件"+(found.length===500?"（先頭500件）":"")),columns(["対象","行","内容"],found,
        ([[i,index,name],n,s])=>[btn(data.files[i].name+" / "+name,async()=>modal(name,viewer(await call("file",{item:i,index})))),n,s]))
    };
    query.onkeydown=e=>{if(e.key==="Enter")find().catch(fail)};
    result.replaceChildren(card(row(file,space(),btn("結果を閉じる",()=>{result.replaceChildren();tabsEl.show(0);return call("clear",{group:"extract"})}),data.files.length>1&&btn("選択分を出力",()=>saveDialog("選択分を出力",d=>call("extractSave",{...d,item:file.selectedIndex,html:false}))),
      btn("全ファイル出力",()=>save(false)),primary("HTML出力",()=>save(true))),
      el("details","",el("summary","","抽出結果を横断検索"),row(query,word,wildcard,exact,btn("検索",find)),hits),
      data.warnings.length?code(data.warnings.join("\n")):null,area));
    tabsEl.show(1);if(!imported)await remember("extract","抽出",opts,data.files.length)
  });
  const formats=el("div","formats");
  for(const name of ["Excel","Word","Access"]){
    const items=init.extensions[name];
    const line=row(el("b","",name),...items.map(ext=>el("span","",ext)));
    formats.append(line);
  }
  src.box.oninput=()=>formats.querySelectorAll("span").forEach(x=>x.classList.toggle("match",src.box.value.toLowerCase().endsWith(x.textContent)));
  src.append(formats,row(sheets,recursive,space(),primary("抽出を実行",()=>show(false))));
  load.append(end(primary("読み込む",()=>show(true))));setup.append(src,load);
  result.append(muted("抽出を実行するか、保存済みの結果を読み込んでください。"));
  historyPanel("extract",hist,o=>{src.box.value=o.paths;sheets.box.checked=o.sheets;recursive.box.checked=o.recursive;tabsEl.show(0)});
  return tabsEl
}
function comparePage(){
  const t=tabs("ファイル・フォルダ比較","SQLオブジェクト比較","テキスト比較","履歴"),[files,sql,text,hist]=t.panels;
  const src=pathCard("比較するファイル・フォルダ",true,"比較する対象を1行に1件ずつ入力、またはドロップ");
  src.box.rows=5;
  const partial=check("ファイル名の部分一致を許可",true);
  async function match(data){
    const matches={};
    while(data.match){
      const [name,choices]=data.match,choice=select(["突合しない",...choices]);
      matches[name]=await new Promise(resolve=>{
        const dlg=modal("比較相手を選択",stack(code(name),choice),[primary("決定",()=>dlg.close("ok"))]);
        dlg.addEventListener("close",()=>resolve(dlg.returnValue==="ok"&&choice.selectedIndex?choice.value:""))
      });
      data=await call("pair",{pair:data.pair,matches})
    }
    return data
  }
  const mode=select(["自動","Officeファイル","通常ファイル"]),ignore=check("VBA保存差分を無視",prefs.VBA保存差分を無視),sheets=check("シートを含む",prefs.シートを含む);
  const load=pathCard("保存した比較を読み込む",false,"比較HTMLまたは比較結果フォルダ"),fileOut=stack(),textOut=stack();
  function render(data,dest){
    const out=dest===text?textOut:fileOut;
    const request=(op,data)=>call(op,{...data,textScope:dest===text});
    out.replaceChildren();dest.append(out);
    const labels=data.files.map((path,i)=>(i+1)+"　"+path.split(/[\\/]/).pop());
    const left=select(labels),right=select(labels),all=check("同一を含む"),view=stack(),detail=stack();
    right.selectedIndex=1;
    let ticket=0;
    const state=select(["全状態"]),order=select(["標準順","名前（昇順）","名前（降順）","更新が新しい順","更新が古い順","サイズが大きい順","サイズが小さい順"]);
    const source=select(["すべての元ファイル"]),query=input("全ファイル内を検索"),matches=stack();
    let visible=[];
    function choices(){
      state.options.length=1;source.options.length=1;
      for(const s of new Set(data.diffs.map(v=>v[1])))state.add(new Option(s,s));
      for(const s of new Set(data.sources.map(v=>v[0])))source.add(new Option(s,s))
    }
    choices();source.onchange=draw;
    state.onchange=order.onchange=draw;
    function draw(){
      left.title=data.files[left.selectedIndex];right.title=data.files[right.selectedIndex];
      const filtered=data.diffs.map(([name,state],index)=>({name,state,index})).filter(v=>(!source.selectedIndex||data.sources[v.index][0]===source.value)&&(state.selectedIndex?v.state===state.value:all.box.checked||v.state!=="同一"));
      ++ticket;
      if(order.selectedIndex)filtered.sort((a,b)=>{
        const i=order.selectedIndex,k=i<=2?0:i<=4?1:2;
        const l=data.sources[a.index][k],r=data.sources[b.index][k];
        if(l==null||r==null)return (l==null)-(r==null);
        return (k===2?l-r:String(l).localeCompare(String(r),"ja",{numeric:true}))*(i%2===0?-1:1)*(k===0?1:-1)
      });
      visible=filtered.map(v=>v.index);matches.replaceChildren();
      detail.replaceChildren();
      view.replaceChildren(filtered.length?split(picker(filtered.map(f=>f.state+"　"+f.name),async i=>{
        const token=++ticket,rows=await request("diff",{index:filtered[i].index});
        if(token===ticket)detail.replaceChildren(comparisonDetail(rows,filtered[i].index,filtered[i].name,request));
      }),detail):muted("違いはありません。"))
    }
    left.className=right.className="fill";
    const change=async()=>{if(left.selectedIndex===right.selectedIndex){right.selectedIndex=(left.selectedIndex+1)%data.files.length}
      data=await match(await request("pair",{pair:[left.selectedIndex,right.selectedIndex]}));choices();draw()};
    left.onchange=right.onchange=change;all.box.onchange=draw;
    const save=html=>saveDialog(html?"比較HTMLの出力":"比較結果の出力",d=>request("compareSave",{...d,html}),!html);
    async function findAll(){
      if(!query.value.trim())return;
      const hits=await request("findDiff",{query:query.value,visible,caseSensitive:exact.box.checked,word:word.box.checked,wildcard:wildcard.box.checked});
      matches.replaceChildren(muted(hits.length+" 件"+(hits.length===500?"（先頭500件）":"")),
        columns(["ファイル","行","内容"],hits,([i,n,s])=>[btn(data.diffs[i][0],async()=>{
          const rows=await request("diff",{index:i}),panel=comparisonDetail(rows,i,data.diffs[i][0],request);
          detail.replaceChildren(panel);panel.jump({side:"diff",line:n})
        }),n,s]))
    }
    const exact=check("大小文字"),word=check("単語"),wildcard=check("ワイルドカード");
    query.onkeydown=e=>{if(e.key==="Enter")findAll().catch(fail)};
    out.append(card(row(title("比較結果"),space(),state,order,all,btn("全ファイル出力",()=>save(false)),primary("HTML出力",()=>save(true))),
      row(left,ib("right-left","入れ替え",()=>{const a=left.selectedIndex;left.selectedIndex=right.selectedIndex;right.selectedIndex=a;return change()}),right),
      row(source,btn("表示分をHTML出力",()=>saveDialog("表示中の比較を出力",d=>request("compareSave",{...d,html:true,visible}),false))),
      el("details","",el("summary","","差分を横断検索"),row(query,exact,word,wildcard,btn("検索",findAll)),matches),
      data.notices.length?code(data.notices.join("\n")):null,view));
    draw();if(dest!==text)requestAnimationFrame(()=>{dest.scrollTop=dest.scrollHeight;enter(out)})
  }
  function start(loadFile=false){
    return run("比較",async()=>{
      const options={partial:partial.box.checked,paths:(loadFile?load:src).box.value,mode:mode.value,sheets:sheets.box.checked,ignore:ignore.box.checked};
      const data=await call(loadFile?"compareLoad":"compare",options);
      const resolved=await match(data);render(resolved,files);if(!loadFile)await remember("compare",mode.value,options,resolved.files.length)
    })
  }
  src.append(row(mode,sheets,ignore,partial,space(),btn("クリア",()=>{src.box.value="";fileOut.replaceChildren();fileOut.remove();return call("clear",{group:"files"})}),primary("比較実行",()=>start())));
  load.append(end(primary("読み込む",()=>start(true))));files.append(src,load);
  const before=input("変更前","",true),after=input("変更後","",true);
  before.rows=after.rows=11;before.className=after.className="mono";
  const live=check("自動比較",true),language=select(init.languages,"プレーンテキスト");
  let pending,continueText=false;
  async function compareText(){
    clearTimeout(pending);
    const data=await call("text",{textScope:true,before:before.value,after:after.value,continueText});
    continueText=true;render(data,text)
  }
  before.oninput=after.oninput=()=>{
    clearTimeout(pending);
    if(live.box.checked)pending=setTimeout(()=>{if(!text.hidden&&page==="compare"&&!active&&!$("dialog[open]"))compareText().catch(fail)},480)
  };
  live.box.onchange=before.oninput;
  text.append(card(el("div","split half",stack(title("変更前"),before),stack(title("変更後"),after)),
    end(live,language,btn("変更前後を出力",()=>saveDialog("テキスト出力",d=>call("textFiles",{...d,before:before.value,after:after.value,language:language.value}),false)),
      btn("クリア",()=>{clearTimeout(pending);continueText=false;before.value=after.value="";textOut.replaceChildren();textOut.remove();return call("clear",{group:"text"})}),
      primary("テキストを比較",()=>run("比較",compareText)))));
  sql.append(sqlForm("compare"));
  historyPanel("compare",hist,o=>{src.box.value=o.paths;partial.box.checked=o.partial??true;mode.value=o.mode||"自動";sheets.box.checked=o.sheets??true;ignore.box.checked=o.ignore??true;t.show(0);
    if(o.load){load.box.value=o.load;start(true)}else if(o.run)start()});
  return t
}
function searchPage(){
  const t=tabs("条件","結果","履歴"),[setup,result,hist]=t.panels;
  const src=pathCard("検索対象",true),keyword=input("検索語"),kind=select(["すべて","VBAコード","名前定義一覧","参照設定","条件付きコンパイル引数","フォーム情報","保護情報","入力情報","プロジェクト情報","モジュール一覧","SHA256","実行ログ"]);
  const recursive=check("サブフォルダを含む",true),dirs=input("除外フォルダ","",true),exclude=input("除外ファイル","",true);
  const folder=input("検索結果の保存先",prefs.保存先),split=check("種類別にまとめる"),log=check("ログを出力");
  const go=()=>run("検索",async()=>{
    const opts={paths:src.box.value,keyword:keyword.value,kind:kind.value,folder:true,recursive:recursive.box.checked,output:folder.value,
      name:"",split:split.box.checked,log:log.box.checked,dirs:dirs.value,exclude:[dirs.value.split("\n"),exclude.value.split("\n")]};
    const data=await call("search",{...opts,exclude:exclude.value});
    result.replaceChildren(card(row(title("一致箇所　"+data.count+" 件"),space(),btn("結果を閉じる",()=>{result.replaceChildren();t.show(0);return call("clear",{group:"search"})}),btn("保存先を開く",()=>call("folder",{path:data.output})),
      primary("TSV出力",()=>saveDialog("TSV出力",d=>call("tsv",d),false))),
      columns(["対象","種類","場所","内容"],data.matches,m=>[m.path,m.kind,m.location,m.value]),
      el("details","",el("summary","","ファイル別の処理結果"),columns(["対象","状態","診断"],data.files.map(f=>[f.path,f.status,f.diagnostic])))));
    t.show(1);await remember("search","検索",opts,data.count);
    if(data.files.some(f=>f.status!=="成功"))return "検索できなかったファイルがあります。処理結果を確認してください。"
  });
  keyword.onkeydown=e=>{if(e.key==="Enter")go()};
  src.append(row(keyword,kind,recursive),el("details","",el("summary","","除外条件"),el("div","split half",dirs,exclude)));
  setup.append(src,card(title("出力設定"),row(folder,btn("参照…",async()=>folder.value=await call("pick",{mode:"folder"})||folder.value)),row(split,log,space(),primary("検索を実行",go))));
  result.append(muted("検索を実行すると、一致した行をここに表示します。"));
  historyPanel("search",hist,o=>{src.box.value=o.paths;keyword.value=o.keyword||"";kind.value=o.kind||"すべて";folder.value=o.output||prefs.保存先;
    recursive.box.checked=o.recursive??true;split.box.checked=o.split;log.box.checked=o.log;dirs.value=o.exclude?.[0].join("\n")||"";exclude.value=o.exclude?.[1].join("\n")||"";t.show(0)});
  return t
}
function theme(){
  const dark=prefs.外観==="dark"||prefs.外観==="auto"&&matchMedia("(prefers-color-scheme:dark)").matches;
  body.className=(dark?"dark":prefs.外観)+(prefs.アニメーション?"":" still")+(active?" busy":"");
  body.style.setProperty("--a",["xp","win7"].includes(prefs.外観)?"":prefs.アクセントカラー);
  body.style.setProperty("--rv-accent","var(--a)");
  body.style.setProperty("--railAccent",dark&&prefs.アクセントカラー.toLowerCase()==="#0065ce"?"#4a9dff":"var(--a)");
  body.style.setProperty("--size",prefs.画面サイズ+"pt");body.style.setProperty("--codeSize",prefs.コードサイズ+"pt");
  body.style.fontFamily=prefs.画面フォント||"";body.style.setProperty("--code",prefs.コードフォント||"Consolas,monospace");
  post("trayTheme",{dark,animations:motion()});
  sidebar.update(dark);
  document.querySelectorAll("[data-icon]").forEach(draw);
  document.querySelectorAll(".flake").forEach(e=>e.remove());
  if(motion()&&prefs.季節テーマ==="snow")for(let i=0;i<35;i++){
    const f=el("span","flake","❄");f.style.cssText="left:"+Math.random()*100+"%;--drift:"+Math.random()*70+"px;animation-duration:"+(7+Math.random()*11)+"s;animation-delay:-"+Math.random()*15+"s;opacity:"+Math.random();body.append(f)
  }

}
function anchor(op){
  const r=$("#logo").getBoundingClientRect(),scale=devicePixelRatio;
  post(op,{x:(r.left+r.width/2)*scale,y:(r.top+r.height/2)*scale,size:r.width*scale,color:prefs.アクセントカラー})
}
async function persist(patch){
  prefs=await call("settings",{settings:patch});
  if(motion()&&document.startViewTransition&&patch.外観!==undefined){
    const transition=document.startViewTransition(theme);
    await transition.ready;
    const origin=$("#utilities button:nth-child(2)").getBoundingClientRect();
    const x=origin.x+origin.width/2,y=origin.y+origin.height/2;
    const radius=Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y));
    document.documentElement.animate(Array.from({length:31},(_,i)=>({
      clipPath:"circle("+radius*(1-(1-i/30)**3)+"px at "+x+"px "+y+"px)"
    })),{duration:480,pseudoElement:"::view-transition-new(root)"});
    await transition.finished;
  }else theme();
}
function openPage(key,push=true){
  if(page&&push&&key!==page){back.push(page);forward=[]}
  if(!pages[key]){
    const factory={extract:extractPage,compare:comparePage,git:gitPage,sql:sqlPage,search:searchPage}[key];
    pages[key]=el("section","",factory());$("#pages").append(pages[key]);
  }
  for(const k in pages)pages[k].hidden=k!==key;
  page=key;sidebar.selectPage(key);
  $("h1").replaceChildren(icon(names[key][1]),key==="extract"?"Officeファイル抽出":names[key][0]);
  if(!active)status("準備完了");
}
async function checkUpdate(){
  const version=await call("update");
  if(!version)return toast("新しい版はありません。");
  if(!active&&await confirmAction("再起動","v"+version+" に更新します。未保存の内容は失われます。"))post("restart")
}
window.addEventListener("keydown",e=>{
  if(!(e.ctrlKey&&e.key.toLowerCase()==="f"))return;
  const scope=$("dialog[open]")||pages[page];
  const target=[...scope.querySelectorAll('input[placeholder*="検索"],input[placeholder="絞り込み"]')]
    .filter(x=>!x.closest("[hidden]")).sort((a,b)=>Number(b.placeholder.includes("横断"))-Number(a.placeholder.includes("横断")))[0];
  if(target){e.preventDefault();const details=target.closest("details");if(details)details.open=true;target.focus();target.select()}
});
async function boot(){
  init=await call("init");prefs=init.settings;
  $(".cancel").onclick=()=>{post("cancel");status("中止を要求しました…")};
  sidebar=makeSidebar();
  const bar=$("#actions");
  bar.append(ib("chevron-left","戻る",()=>{if(back.length){forward.push(page);openPage(back.pop(),false)}}),
    ib("chevron-right","進む",()=>{if(forward.length){back.push(page);openPage(forward.pop(),false)}}),
    ib("arrows-rotate","更新を確認",checkUpdate),
    ib("minus","最小化",()=>post("min")),ib("window-maximize","最大化・元に戻す",()=>post("max")),
    ib("xmark","閉じて通知領域に格納",()=>post("hide")));
  bar.lastChild.classList.add("close");
  for(const node of [$("header")]){
    node.onmousedown=e=>{if(!e.button&&!e.target.closest("button"))post("drag")};
    node.ondblclick=e=>{if(!e.target.closest("button"))post("max")};
  }

  theme();openPage(init.start.page||"extract");
  if(init.start.paths||init.start.load)replay[page]?.(init.start);
  requestAnimationFrame(()=>anchor("ready"));
  if(init.warning&&await confirmAction("設定を復旧",init.warning+"\n元のファイルを退避して初期設定を作成しますか？")){
    prefs=await call("recover");theme()
  }
  let notified;
  async function pollUpdate(){
    if(!prefs.自動更新確認){notified=null;return}
    if(active)return;
    const version=await call("update");
    if(version&&version!==notified&&prefs.自動更新確認){
      notified=version;toast("新しい版 v"+version+" を利用できます。")
    }
  }
  pollUpdate().catch(fail);
  setInterval(()=>pollUpdate().catch(fail),3600000)
}
