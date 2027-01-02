"use strict";
const $=s=>document.querySelector(s), body=document.body, bridge=window.chrome.webview;
let init,prefs,seq=0,page="",active=0,hostHidden=false;
const requests=new Map(),pages={},nav={},replay={},histories={};
const names={extract:["ファイル抽出","file-lines"],sql:["SQL","database"],compare:["比較","clone"],search:["検索","magnifying-glass"],git:["Git","code-branch"]};
const motion=()=>prefs?.アニメーション;
function animate(el,frames,duration=240){
  if(motion())el.animate(frames,{duration,easing:"cubic-bezier(.18,.78,.18,1)"});
}
function enter(el){animate(el,[{transform:"translateY(6px)",opacity:0},{transform:"none",opacity:1}])}
const sessionLog=[],logCategories=["アプリ","抽出","比較","検索","Git","SQL","設定"];
let job=null,logOpen=false,pendingGit=0;
function category(){
  return job?.category||($(".hub[open]")?"設定":({extract:"抽出",compare:"比較",search:"検索",git:"Git",sql:"SQL"})[page]||"アプリ")
}
function logLine(text,level="INFO",group=category()){
  const time=new Date().toLocaleTimeString("ja-JP",{hour12:false,hour:"2-digit",minute:"2-digit",second:"2-digit"});
  for(const part of String(text).split(/\r?\n/)){
    const clean=part.replace(/((?:password|token|パスワード|authorization)\s*[:=]\s*).*/ig,"$1***");
    sessionLog.push({category:group,level,line:time+"  "+level.padEnd(7)+"  ["+group+"]  "+clean})
  }
  if(sessionLog.length>1000)sessionLog.splice(0,sessionLog.length-1000);
  if(logOpen||$(".logText"))document.dispatchEvent(new Event("logChanged"))
}
let logTimer;
document.addEventListener("logChanged",()=>{
  if(!logOpen)return;
  clearTimeout(logTimer);
  logTimer=setTimeout(()=>{if(logOpen)post("logChanged",{entries:sessionLog})},100)
});
async function openLogWindow(){
  await call("logWindow",{entries:sessionLog,dark:body.classList.contains("dark"),folder:prefs.保存先,name:await call("logName")});
  logOpen=true
}
function status(text,error=false){
  const label=$("#status");
  label.textContent=String(text).split("\n")[0];label.title=String(text);
  logLine(text,error===true?"ERROR":error||"INFO")
}
function toast(text,error=false,actions=[],duration){
  const msg=String(text);
  const level=error===true?"ERROR":error||(/失敗|できません|読み込めません/.test(msg.split("\n")[0])?"ERROR":"INFO");
  status(msg,level);

  if(job&&job.collect&&!actions.length){
    const priority={INFO:0,WARNING:1,ERROR:2};
    if(!job.notice||priority[level]>=priority[job.notice.level])job.notice={msg,level};
    return
  }
  if(document.hidden||hostHidden)post("notify",{text:msg.slice(0,240)});
  return notices.show(msg,level,category(),actions,duration)
}
function fail(e){toast(e.message||String(e),true)}
window.addEventListener("unhandledrejection",e=>fail(e.reason));
window.addEventListener("error",e=>fail(e.error||e.message));
function post(op,data={}){bridge.postMessage({op,id:0,...data})}
function call(op,data={},files){
  const id=++seq,source=op==="clipboard"?document.activeElement:null;
  const preview=op==="git"&&data.action==="diff";
  if(preview)pendingGit++;
  if(!manualUpdate&&(preview||op==="settings"&&data.settings?.自動更新確認===false))post("stopUpdate");
  return new Promise((resolve,reject)=>{
    requests.set(id,{resolve:value=>{if(source)copied(source);resolve(value)},reject});
    if(files)bridge.postMessageWithAdditionalObjects({id,op,...data},files);
    else bridge.postMessage({id,op,...data});
  }).finally(()=>{if(preview)pendingGit--});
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
  if(key==="settings")await openSettings();
  else if(key==="extract"||key==="compare"){
    openPage(key);pages[key].firstChild.show(0);pages[key].firstChild.showInput?.()
  }
}
bridge.addEventListener("message",({data})=>{
  if(data.trayPage){fromTray(data.trayPage).catch(fail);return}
  if(data.windowState){windowChanged(data.windowState);return}
  if(data.closeRequested){requestHide();return}
  if(data.detachedEvent){document.dispatchEvent(new CustomEvent("detachedEvent",{detail:data}));return}
  if(data.detachedClosed){document.dispatchEvent(new CustomEvent("detachedClosed",{detail:data.detachedClosed}));return}
  if(data.logClosed){logOpen=false;return}
  if(data.logPath){
    call("pathLocation",{text:data.logPath,position:data.position}).then(path=>path&&call("folder",{path})).catch(fail);return
  }
  if(data.clearLog){sessionLog.length=0;document.dispatchEvent(new Event("logChanged"));return}
  if(data.log){logLine(data.log,data.level);return}
  if(data.progress){status(data.progress);job?.onProgress?.(data.progress);return}
  const item=requests.get(data.id);if(!item)return;
  requests.delete(data.id);
  if(data.details&&!data.cancelled)logLine(data.details,"ERROR");
  if(data.error)item.reject(Object.assign(Error(data.error),{cancelled:data.cancelled}));else item.resolve(data.result)
});
async function run(label,fn){
  if(active){toast("処理の完了をお待ちください。","WARNING");return}
  const sql=label.startsWith("SQL"),cancel=$(".cancel");
  job={category:sql?"SQL":category(),started:performance.now(),collect:true};
  active++;body.classList.add("busy");$("#pages").inert=true;$("#utilities button").disabled=true;
  post("task",{active:true,sql});
  cancel.disabled=false;cancel.hidden=!(sql||["抽出","比較","検索"].includes(label));
  status(label+"…");
  try{
    const notice=await fn();
    if(typeof notice==="string"&&notice)toast(notice,true)
  }catch(error){toast(error.message||error,error.cancelled?"WARNING":true)}
  finally{
    job.collect=false;
    const seconds=Math.floor((performance.now()-job.started)/1000);
    const elapsed="（"+(seconds>=60?Math.floor(seconds/60)+"分":"")+seconds%60+"秒）";
    const result=job.notice||{msg:label+"が完了しました。",level:"INFO"};
    active--;body.classList.remove("busy");$("#pages").inert=false;$("#utilities button").disabled=false;
    cancel.hidden=true;
    toast(result.msg.replace(/^[^\n]*/,s=>s+elapsed),result.level);
    job=null;post("task",{active:false,sql:false})
  }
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
  if(key==="window-restore"&&!init.icons[key]){
    svg.setAttribute("viewBox","0 0 20 20");svg.innerHTML='<path stroke="currentColor" fill="none" stroke-width="1.5" d="M3 7h10v10H3zM7 7V3h10v10h-4"/>';return
  }
  if(key==="bell"){
    svg.setAttribute("viewBox","0 0 24 24");svg.innerHTML='<path fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="2" d="M6 9a6 6 0 0 1 12 0c0 6 3 6 3 8H3c0-2 3-2 3-8M10 20a2 2 0 0 0 4 0M12 1v2"/>';return
  }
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
function languageSelect(items,value){
  const node=select(items,value);
  node.setAttribute("aria-label","コードの言語");
  function open(){
    const field=input("言語を検索"),list=el("select","fill");
    list.size=10;list.setAttribute("aria-label","言語の候補");
    const choose=()=>{
      if(list.selectedIndex<0)return;
      node.value=list.value;dlg.close();node.dispatchEvent(new Event("change",{bubbles:true}))
    };
    const dlg=modal("言語を選択",stack(field,list),[btn("キャンセル",()=>dlg.close()),primary("決定",choose)]);
    function search(){
      const term=field.value.toLowerCase().trim();
      const found=items.filter(s=>(s+" "+(init.aliases[s]||"")).toLowerCase().includes(term));
      list.replaceChildren(...found.map(s=>new Option(s,s)));
      list.selectedIndex=found.length?(term?0:Math.max(0,found.indexOf(node.value))):-1
    }
    field.oninput=search;list.ondblclick=choose;
    dlg.onkeydown=e=>{
      if(e.isComposing)return;
      if(e.key==="Enter"&&[field,list].includes(e.target)){e.preventDefault();choose()}
      if(e.target===field&&["ArrowDown","ArrowUp"].includes(e.key)&&list.length){
        e.preventDefault();list.selectedIndex=Math.max(0,Math.min(list.length-1,list.selectedIndex+(e.key==="ArrowDown"?1:-1)))
      }
    };
    search();field.focus()
  }
  node.onmousedown=e=>{if(!e.button){e.preventDefault();open()}};
  node.onkeydown=e=>{if([" ","Enter","F4"].includes(e.key)){e.preventDefault();open()}};
  return node
}
function track(group,b){
  if(!b)return;
  const t=group.firstChild;
  t.style.transform="translate("+b.offsetLeft+"px,"+b.offsetTop+"px)";
  if(group.tagName!=="NAV"){t.style.width=b.offsetWidth+"px";t.style.height=b.offsetHeight+"px"}
  for(const n of group.querySelectorAll("button")){n.classList.toggle("active",n===b);n.setAttribute("aria-pressed",n===b)}
}
function draggableTabTrack(bar){
  const plate=bar.firstChild;
  let drag;
  function move(e){
    if(!drag||drag.id!==e.pointerId)return;
    if(!drag.moving&&Math.abs(e.clientX-drag.x)+Math.abs(e.clientY-drag.y)<10)return;
    drag.moving=true;
    bar.classList.add("dragging");
    const rect=bar.getBoundingClientRect(),x=e.clientX-rect.left+bar.scrollLeft,y=e.clientY-rect.top+bar.scrollTop;
    const hit=document.elementFromPoint(e.clientX,e.clientY)?.closest("button:enabled");
    drag.target=hit?.parentNode===bar?hit:null;
    const clamp=(v,max)=>Math.max(drag.inset,Math.min(max-drag.inset,v));
    const left=clamp(x-drag.dx,bar.clientWidth-plate.offsetWidth);
    const top=clamp(y-drag.dy,bar.scrollHeight-plate.offsetHeight);
    plate.style.transform="translate("+left+"px,"+top+"px)";
  }
  function finish(commit){
    if(!drag)return;
    const {id,target,pressed,moving}=drag;
    drag=null;
    window.removeEventListener("blur",cancel);
    window.removeEventListener("keydown",escape,true);
    if(bar.hasPointerCapture(id))bar.releasePointerCapture(id);
    bar.classList.remove("dragging");
    const dest=moving?target:pressed;
    if(commit&&dest?.offsetWidth&&!dest.disabled&&dest.parentNode===bar){
      bar.show(Array.prototype.indexOf.call(bar.children,dest)-1);
      dest.focus({preventScroll:true})
    }else bar.select(bar.index)
  }
  function cancel(){finish(false)}
  function escape(e){
    if(e.key==="Escape"){e.preventDefault();e.stopPropagation();cancel()}
  }
  bar.onpointerdown=e=>{
    const pressed=e.target.closest("button.active:enabled");
    if(!pressed||e.button||!e.isPrimary||drag)return;
    const rect=plate.getBoundingClientRect();
    drag={id:e.pointerId,pressed,x:e.clientX,y:e.clientY,dx:e.clientX-rect.left,dy:e.clientY-rect.top,
      inset:parseFloat(getComputedStyle(bar).paddingLeft)};
    bar.setPointerCapture(e.pointerId);
    window.addEventListener("blur",cancel);
    window.addEventListener("keydown",escape,true)
  };
  bar.onpointermove=move;
  bar.onpointerup=e=>{if(drag?.id===e.pointerId){move(e);finish(true)}};
  bar.onlostpointercapture=bar.onpointercancel=cancel;
}
// 選択肢は文字列または {label, icon}。縦横どちらも同じ選択板を使う。
function tabBar(labels,change,vertical=false){
  const bar=el("div",vertical?"bar vertical":"bar",el("i","track"));
  labels.forEach((item,i)=>{
    const b=btn(item.label??item,()=>change(i));
    if(item.icon)b.prepend(icon(item.icon));
    bar.append(b)
  });
  bar.select=i=>{bar.index=i;track(bar,bar.children[i+1])};
  bar.show=change;
  draggableTabTrack(bar);
  new ResizeObserver(()=>bar.select(bar.index)).observe(bar);
  return bar
}
function tabs(...labels){
  const bar=tabBar(labels,i=>root.show(i)),nodes=labels.map(()=>el("div","tabpanel")),root=el("div","tabs",bar,...nodes);
  root.show=i=>{
    const previous=root.index,b=bar.children[i+1];
    if(!b||b.disabled||b.hidden)return;
    nodes.forEach((n,j)=>n.hidden=i!==j);bar.select(i);root.index=i;
    if(previous!==undefined&&previous!==i&&root.offsetHeight&&root.offsetHeight<=260){
      animate(nodes[i],[{opacity:.65,translate:(i>previous?9:-9)+"px 0"},{opacity:1,translate:"none"}],200)
    }
    if(root.isConnected&&pages[page]?.contains(root)&&!root.closest("[hidden]"))route.remember();
    nodes[i].onshow?.();
  };
  root.panels=nodes;root.show(0);return root;
}
function modal(label,content,actions=[]){
  const dlg=el("dialog"),close=()=>dlg.close();
  dlg.append(stack(row(title(label),space(),ib("xmark","閉じる",close)),content,end(...actions)));
  dlg.onclose=()=>{if(dlg.querySelector("#toast"))body.append($("#toast"));dlg.remove()};body.append(dlg);dlg.showModal();return dlg
}

function pathCard(label,multi=false,hint="ファイルまたはフォルダをドロップ、またはパスを入力",folders=true){
  const box=input(hint,"",true);
  const addPaths=officePathInput(box,multi,hint.includes("HTML")?"html":"path"),add=value=>value&&addPaths(officePaths(value),true);
  const pick=async mode=>add(await call("pick",{mode}));
  const root=card(row(title(label),space(),btn("ファイルを追加…",()=>pick(multi?"files":"file")),folders&&btn("フォルダを追加…",()=>pick("folder"))),box);
  root.box=box;
  let leave;
  root.ondragenter=root.ondragover=e=>{
    e.preventDefault();clearTimeout(leave);
    if(!box.classList.contains("drop"))box.classList.add("drop")
  };
  root.ondragleave=e=>{
    clearTimeout(leave);
    if(!root.contains(e.relatedTarget))leave=setTimeout(()=>box.classList.remove("drop"),60)
  };
  root.ondrop=async e=>{
    clearTimeout(leave);box.classList.remove("drop");await addPaths(await officeDropPaths(e),true)
  };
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
function copyTable(rows){
  const table=el("table");
  const text=rows.map(row=>{
    const tr=table.insertRow();
    return row.map(value=>{
      const s=String(value??""),td=tr.insertCell();
      if(s.length>15||!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)){
        td.setAttribute("x:str",s);td.setAttribute("style","mso-number-format:\\@;white-space:pre")
      }
      s.split(/\r\n?|\n/).forEach((line,i)=>{
        if(i){const br=el("br");br.setAttribute("style","mso-data-placement:same-cell");td.append(br)}
        td.append(line)
      });
      return /["\t\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s
    }).join("\t")
  }).join("\n");
  return call("clipboard",{text,html:table.outerHTML})
}
// 画面上の行番号と元データの番号を分け、絞り込み後も同じ対象を開く。
function resultGrid(headers,rows,selectRow){
  const host=el("div","resultGrid"),filters=new Map();
  let order,view,table,anchor,focus;
  const value=(i,c)=>String(rows[i][c]??"");
  function range(){
    return [Math.min(anchor.r,focus.r),Math.max(anchor.r,focus.r),Math.min(anchor.c,focus.c),Math.max(anchor.c,focus.c)]
  }
  function paint(){
    if(!focus)return;
    const [a,b,x,y]=range();
    for(const tr of table.querySelectorAll("tbody tr")){
      const r=+tr.dataset.row;
      tr.classList.toggle("selected",r===focus.r);
      for(const td of tr.cells)td.classList.toggle("chosen",r>=a&&r<=b&&td.cellIndex>=x&&td.cellIndex<=y)
    }
  }
  function move(r,c,extend,scroll=false){
    if(!view.length)return;
    const previous=focus;
    focus={r:Math.max(0,Math.min(r,view.length-1)),c:Math.max(0,Math.min(c,headers.length-1))};
    if(!extend||!anchor)anchor=focus;
    if(scroll)table.reveal(focus.r);
    paint();
    if(previous?.r!==focus.r)selectRow?.(view[focus.r])
  }
  function menu(c){
    const field=input("値を検索"),list=el("div","stack scroll");
    const values=[...new Set(rows.map((_,i)=>value(i,c)))].sort((a,b)=>a.localeCompare(b,"ja",{numeric:true}));
    const chosen=new Set(filters.get(c)||values);
    let visible;
    function fill(){
      visible=values.filter(v=>v.toLowerCase().includes(field.value.toLowerCase()));
      list.replaceChildren(...visible.map(v=>{
        const item=check(v||"（空白）",chosen.has(v));
        item.box.onchange=()=>item.box.checked?chosen.add(v):chosen.delete(v);
        return item
      }))
    }
    const update=()=>{dlg.close();draw()};
    const sort=dir=>{order={c,dir};update()};
    const toggle=on=>{for(const v of visible)on?chosen.add(v):chosen.delete(v);fill()};
    const dlg=modal(headers[c],stack(row(btn("昇順",()=>sort(1)),btn("降順",()=>sort(-1)),btn("並べ替え解除",()=>{order=null;update()})),
      field,row(btn("すべて選択",()=>toggle(true)),btn("選択解除",()=>toggle(false))),list),
      [btn("すべてリセット",()=>{filters.clear();order=null;update()}),btn("キャンセル",()=>dlg.close()),primary("適用",()=>{
        if(chosen.size===values.length)filters.delete(c);else filters.set(c,chosen);
        update()
      })]);
    list.style.maxHeight="36vh";field.oninput=fill;fill();field.focus()
  }
  function draw(){
    view=rows.map((_,i)=>i).filter(i=>Array.from(filters).every(([c,set])=>set.has(value(i,c))));
    if(order){
      const {c,dir}=order,cmp=new Intl.Collator("ja",{numeric:true});
      const numeric=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d{1,6})?$/;
      const rank=s=>!s?2:numeric.test(s)?0:1;
      view.sort((i,j)=>{
        const a=value(i,c),b=value(j,c),diff=rank(a)-rank(b);
        return dir*(diff||(rank(a)===0?Number(a)-Number(b):cmp.compare(a,b)))
      })
    }
    table=columns(headers,view,i=>rows[i]);table.classList.add("officeHistory");table.tabIndex=0;
    table.querySelectorAll("th").forEach((th,c)=>{
      th.append(ib("filter",headers[c]+"の絞り込み・並べ替え",()=>menu(c)));
      th.classList.toggle("filtered",filters.has(c));
      if(order?.c===c)th.append(order.dir===1?"↑":"↓")
    });
    table.onkeydown=e=>{
      if(e.target!==table||!focus)return;
      const {r,c}=focus;
      const step={ArrowDown:[r+1,c],ArrowUp:[r-1,c],ArrowLeft:[r,c-1],ArrowRight:[r,c+1],Home:[0,c],End:[view.length-1,c]}[e.key];
      if(step){e.preventDefault();move(...step,e.shiftKey,true)}
      if(e.ctrlKey&&e.key.toLowerCase()==="a"){e.preventDefault();anchor={r:0,c:0};move(view.length-1,headers.length-1,true)}
      if(e.ctrlKey&&e.key.toLowerCase()==="c"){
        e.preventDefault();const [a,b,x,y]=range();
        copyTable(view.slice(a,b+1).map(i=>rows[i].slice(x,y+1))).catch(fail)
      }
    };
    function point(e){
      const td=e.target.closest("td");if(!td)return;
      if(e.type==="pointerdown"){e.preventDefault();table.focus({preventScroll:true})}
      move(+td.parentNode.dataset.row,td.cellIndex,e.shiftKey||e.type==="pointerover")
    }
    table.onpointerdown=e=>{if(!e.button)point(e)};
    table.onpointerover=e=>{if(e.buttons===1&&document.activeElement===table)point(e)};
    table.addEventListener("scroll",paint);
    host.replaceChildren(table);
    anchor=focus=null;
    if(view.length)move(0,0,false);else selectRow?.(-1)
  }
  draw();return host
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
function diffTable(rows,name="差分",annotate,options={}){
  const defaultChanges=rows.some(r=>r[0]==="項目")||/\.(csv|tsv|json)$/i.test(name)?prefs.表の差分のみ:prefs.コードの差分のみ;
  const changes=check("差分のみ",options.changes??defaultChanges),filter=input("差分を検索"),out=stack();
  const count=muted(""),button=btn("選択範囲にコメント",()=>annotate(selection));
  let selection=null,notes=[],current=-1,visible=[],spans=[],generation=0,layout,grid,highlight={},pinned=false;
  const lang=languageSelect(["自動",...init.languages],options.language||"自動");
  const pins=options.pins||new Set();
  function bindNotes(cell,entries,ranges){
    if(!entries.length)return ()=>null;
    const key=entry=>JSON.stringify(entry.pos);
    function candidates(e){
      const column=e.target.dataset.noteColumn;
      return column==null?entries:entries.filter((entry,i)=>+column>=ranges[i][0]&&+column<ranges[i][1])
    }
    function pointed(e){
      const column=e.target.dataset.noteColumn;
      if(column!=null){
        const i=ranges.findIndex(([lo,hi])=>+column>=lo&&+column<hi);
        if(i>=0)return entries[i]
      }
      return entries.length===1?entries[0]:null
    }
    let hover=[];
    function paint(){
      const shown=entries.filter(entry=>pinned||pins.has(key(entry))||hover.includes(entry));
      if(shown.length)cell.dataset.note=shown.map(({note})=>note.user_id+"　"+note.text).join("\n");
      else delete cell.dataset.note;
      cell.classList.toggle("pinnedNote",shown.length>0);
      cell.classList.toggle("floatingNote",shown.length>0&&!pinned&&!shown.some(v=>pins.has(key(v))))
    }
    cell.onpointerover=e=>{hover=candidates(e);paint()};
    cell.onpointerleave=()=>{hover=[];paint()};
    cell.onclick=e=>{
      const entry=pointed(e);
      if(!entry||!getSelection().isCollapsed||pinned)return;
      const id=key(entry);
      if(pins.has(id))pins.delete(id);else pins.add(id);
      paint()
    };
    cell.ondblclick=e=>{const entry=pointed(e);if(entry)annotate?.(entry.pos)};
    pointed.candidates=candidates;
    paint();return pointed
  }
  const stateClass=state=>state==="削除"?"minus":state==="追加"?"plus":"";
  function renderLine(n){
    const [state,l,r,s]=rows[n-1],cell=el("span","diffText");
    cell.dataset.line=n;cell.tabIndex=annotate?0:-1;
    const relevant=notes.filter(({pos})=>{
      const no={old:l,new:r,diff:n}[pos.side];
      return no&&no>=pos.line&&no<=(pos.end_line||pos.line)
    });
    const ranges=relevant.map(({pos})=>{
      const no={old:l,new:r,diff:n}[pos.side];
      return [no===pos.line?pos.start_column??0:0,no===pos.end_line?pos.end_column:Infinity]
    });
    officePaint(cell,s,spans[n-1],layout?.highlights[n-1],ranges,highlight[n]);
    const pointed=bindNotes(cell,relevant,ranges);
    const add=e=>{
      const matches=pointed.candidates?.(e)||[];
      if(selection||matches.length<2)return annotate?.(selection||pointed(e)?.pos||{side:"diff",line:n});
      chooseComment(matches,annotate)
    };
    if(annotate){
      cell.oncontextmenu=e=>{e.preventDefault();selectRange();add(e)};
      cell.onkeydown=e=>{if(e.ctrlKey&&e.code==="Space"){e.preventDefault();add(e)}}
    }
    return Object.assign([l,r,cell],{cls:stateClass(state)})
  }
  function selectRange(){
    const sel=getSelection();button.disabled=true;selection=null;
    if(!sel.rangeCount||sel.isCollapsed)return;
    const range=sel.getRangeAt(0);
    function point(node,offset){
      const cell=(node.nodeType===1?node:node.parentElement).closest("[data-line]");
      if(!cell||!out.contains(cell))return null;
      const prefix=document.createRange();prefix.selectNodeContents(cell);prefix.setEnd(node,offset);
      return [+cell.dataset.line,Array.from(prefix.toString()).length]
    }
    const a=point(range.startContainer,range.startOffset),b=point(range.endContainer,range.endOffset);
    if(a&&b&&b[0]-a[0]===visible.indexOf(b[0])-visible.indexOf(a[0])&&(a[0]!==b[0]||b[1]>a[1])){
      selection={side:"diff",line:a[0],start_column:a[1],end_line:b[0],end_column:b[1]}
    }
    button.disabled=!selection
  }
  if(annotate){out.onmouseup=selectRange;out.onkeyup=selectRange}
  function reveal(index){
    if(!visible.length||!grid)return;
    current=Math.min(visible.length-1,Math.max(0,index));
    if(options.editing){
      const n=visible[current],r=rows[n-1];
      options.reveal(r,highlight[n]?.[0]);return
    }
    grid.reveal(current)
  }
  let lastViewport=[0,0];
  function fill(preserve=false){
    const oldTop=grid?.scrollTop||0,old=visible[current];
    selection=null;button.disabled=true;current=-1;
    const query=filter.value.toLowerCase();
    const delta=changes.box.checked&&layout?new Set(layout.changes):null;
    visible=rows.flatMap(([state,,,s],i)=>(!changes.box.checked||(delta?delta.has(i):state!=="同一"))&&String(s).toLowerCase().includes(query)?[i+1]:[]);
    count.textContent=visible.length+" 行　+"+rows.filter(v=>v[0]==="追加").length+"　−"+rows.filter(v=>v[0]==="削除").length;
    if(options.editing){if(preserve)current=visible.indexOf(old);return}
    grid=columns(["旧","新","内容"],visible,renderLine);grid.classList.add("diff");
    grid.addEventListener("scroll",()=>{if(grid.clientHeight)lastViewport=officeViewport(grid)});
    out.classList.toggle("mapped",visible.length>0);
    out.replaceChildren(visible.length?grid:muted("該当する差分はありません。"));
    if(visible.length)officeMap(out,grid,rows,notes,visible.map(n=>n-1),null,next);
    if(preserve){current=visible.indexOf(old);grid.scrollTop=oldTop}
  }
  async function next(){
    if(!visible.length)return;
    const blocks=layout?.blocks||rows.flatMap(([s],i)=>s==="追加"||s==="削除"?[i]:[]);
    const target=blocks.map(i=>visible.indexOf(i+1)).filter(i=>i>=0);
    const [first,last]=options.editing?[0,visible.length]:officeViewport(grid);
    const start=current>=first&&current<=last?current:first-1;
    const nextIndex=target.find(i=>i>start);
    if(nextIndex!==undefined)return reveal(nextIndex);
    if(options.next&&await options.next())return;
    if(target.length)reveal(target[0])
  }
  async function color(){
    const tick=++generation;
    const data=await call("syntax",{name,rows,language:lang.selectedIndex?lang.value:""});
    if(tick!==generation)return;
    spans=data.spans;lang.title=data.language;fill(true);repaint();root.refreshSide?.()
  }
  lang.onchange=()=>{options.onLanguage?.(lang.selectedIndex?lang.value:"");color().catch(fail)};
  changes.box.onchange=()=>{options.onChanges?.(changes.box.checked);fill()};
  filter.oninput=()=>fill();fill();
  const syncId=options.syncId||"diff"+(++seq);
  const pop=btn("別窓で表示",options.detach||(()=>call("detach",{syncId,title:name,rows,changes:changes.box.checked,dark:body.classList.contains("dark")})));
  function copyLines(indices,sel){
    return officeCopy(rows,indices.map(n=>[n-1]),spans,layout,sel)
  }
  out.oncopy=e=>{
    selectRange();if(!selection)return;
    e.preventDefault();copyLines(visible.filter(n=>n>=selection.line&&n<=selection.end_line),selection).catch(fail)
  };
  const copy=ib("copy","表示内容をコピー",()=>copyLines(visible));
  const controls=options.editing?row(count,space(),btn("次の差分",next),copy,pop):
    row(filter,lang,changes,count,btn("次の差分",next),annotate&&button,copy,pop);
  controls.classList.add("officeControls");
  const root=stack(controls,options.editing?null:out);
  function repaint(){if(layout)options.paint?.(layout,spans,notes,highlight)}
  root.bindNotes=bindNotes;
  root.notes=(data,pin=false)=>{notes=data;pinned=pin;fill(true);repaint()};
  root.jump=(pos,matches={})=>{
    changes.box.checked=false;filter.value="";highlight=matches;fill();repaint();
    const i=rows.findIndex((r,j)=>({file:1,diff:j+1,old:r[1],new:r[2]})[pos.side]===pos.line);
    if(i>=0)reveal(i)
  };
  root.current=()=>{
    const [a,b]=grid?.clientHeight?officeViewport(grid):lastViewport;
    return visible[current>=a&&current<=b?current:a]||1
  };
  root.syntax=()=>spans;
  root.language=lang;
  root.changes=changes.box;
  root.goTo=n=>{const i=visible.indexOf(n);if(i>=0)reveal(i)};
  root.changeView=v=>{changes.box.checked=v;fill(true);root.refreshSide?.(v)};
  root.ready=(options.request?options.request("diffLayout",{index:options.index}):call("diffLayout",{rows})).then(data=>{
    layout=data;fill(true);repaint();return data
  }).catch(fail);
  color().catch(fail);
  return root
}
function saveDialog(label,save,full=true){
  return officeExport(label,save,{html:label.includes("HTML"),office:full,full})
}
function historyPanel(key,panel,restore){
  replay[key]=restore;histories[key]=panel;
  const detail=check(key==="sql"?"オブジェクト名を複数行で表示":"フルパスを複数行で表示",key!=="extract");
  const widths=[154,110,0,85,90];
  let current=0;
  panel.onshow=async()=>{
    const rows=await call("history",{page:key});
    current=Math.max(0,Math.min(current,rows.length-1));
    const action=async execute=>{
      const o=rows[current].options;
      if(execute&&key==="extract"){
        const conditions=["選択した条件で抽出処理を再度実行します。よろしいですか？","",
          "対象",o.paths,"","シートを含む："+(o.sheets?"はい":"いいえ"),
          "サブフォルダを含む："+(o.recursive?"はい":"いいえ")];
        if(!await confirmAction("再実行",conditions.join("\n")))return
      }
      return restore(o,execute)
    };
    const table=columns(["実行日時","モード","対象",key==="sql"?"件数":"ファイル数","結果"],rows.map(r=>{
      const o=r.options,paths=o.paths.split("\n").filter(Boolean);
      const full=[o.connection&&"接続先："+o.connection,o.keyword&&"検索語："+o.keyword,...paths,o.output&&"出力先："+o.output].filter(Boolean).join("\n");
      const short=(o.keyword?"「"+o.keyword+"」 ":"")+(paths[0]?.split(/[\\/]/).pop()||"—")+(paths.length>1?" ほか"+(paths.length-1)+"件":"");
      const label=el("span","",detail.box.checked?full:short);label.title=full;
      return [r.time.replace("T"," "),r.mode,label,r.count,r.status]
    }));
    table.classList.add("officeHistory");
    table.classList.toggle("shortPaths",!detail.box.checked);
    const headers=Array.from(table.querySelectorAll("th"));
    function resize(){
      table.firstChild.style.minWidth=widths.reduce((sum,x)=>sum+(x||150),0)+"px";
      headers.forEach((header,i)=>header.style.width=widths[i]?widths[i]+"px":"")
    }
    resize();
    headers.forEach((header,i)=>{
      const grip=el("i","historyGrip");header.append(grip);
      grip.onpointerdown=e=>{
        if(e.button)return;
        e.preventDefault();grip.setPointerCapture(e.pointerId);
        const start=e.clientX,width=header.offsetWidth;
        grip.onpointermove=p=>{widths[i]=Math.max(64,width+p.clientX-start);resize()}
      };
      grip.onlostpointercapture=()=>grip.onpointermove=null
    });
    function selectRow(n){
      current=n;
      for(const tr of table.querySelectorAll("tbody tr"))tr.classList.toggle("selected",Number(tr.dataset.row)===current)
    }
    table.onclick=e=>{const tr=e.target.closest("tbody tr");if(tr)selectRow(+tr.dataset.row)};
    table.tabIndex=0;table.onkeydown=e=>{
      if(["ArrowUp","ArrowDown"].includes(e.key)&&rows.length){e.preventDefault();selectRow(Math.max(0,Math.min(rows.length-1,current+(e.key==="ArrowUp"?-1:1))));table.reveal(current)}
    };
    selectRow(current);
    const reset=btn(key==="extract"?"履歴を削除":"履歴を消去",async()=>{
      if(await confirmAction("消去","この画面の履歴を消去しますか？")){await call("history",{page:key,record:[]});panel.onshow()}
    });
    if(key==="extract")reset.classList.add("deleteHistory");
    reset.disabled=!rows.length;
    const note=(prefs.履歴を保存?"":"履歴の保存はオフです。")+"過去"+prefs.履歴日数+"日間・最新"+prefs.履歴件数+"件まで。";
    panel.replaceChildren(card(row(muted(note),space(),reset),detail,
      rows.length?table:muted("実行履歴はありません。"),rows.length>0&&end(btn("条件を復元",()=>action(false)),primary("再実行",()=>action(true)))))
  };
  detail.box.onchange=panel.onshow;
  const refresh=()=>{if(panel.isConnected&&!panel.hidden)panel.onshow().catch(fail)};
  document.addEventListener("historyChanged",refresh);
  window.addEventListener("preferences",refresh)
}
async function remember(page,mode,options,count,status="成功",time=recordTime()){
  if(prefs.履歴を保存)await call("history",{page,record:{time,mode,status,count:String(count),options}})
}
function extractPage(){
  const tabsEl=tabs("抽出設定","結果","履歴"),[setup,result,hist]=tabsEl.panels;
  const src=pathCard("対象ファイル・フォルダ"),load=pathCard("過去に抽出した結果を読み込む",false,"抽出HTMLまたは抽出結果フォルダ");
  const sheets=check("シートを含む",prefs.シートを含む),recursive=check("サブフォルダを含む");
  const restored=restoredOptions(()=>{sheets.box.checked=prefs.シートを含む;recursive.hidden=true});recursive.hidden=true;
  window.addEventListener("preferences",e=>{if(restored.hidden&&sheets.box.checked===e.detail.シートを含む)sheets.box.checked=prefs.シートを含む});
  const show=async imported=>run(imported?"読み込み":"抽出",async()=>{
    const paths=(imported?load:src).box.value;
    let data;
    if(imported)data=await call("extractLoad",{paths});
    else{
      const scan=await call("scanExtract",{paths});
      const recurse=scan.nested?(restored.hidden?await chooseFolders(scan.direct,scan.nested):recursive.box.checked):false;
      if(recurse===null){toast("抽出をキャンセルしました。");return}
      const count=scan.direct+(recurse?scan.nested:0);
      if(!count)return "対象のOfficeファイルがありません。";
      if(count>=5&&!await confirmAction("続行",count+"ファイルを抽出しようとしています。続行しますか？")){toast("抽出をキャンセルしました。");return}
      const opts={paths,sheets:sheets.box.checked,recursive:recurse,folder:scan.folder};
      data=await withHistory("extract",recurse?"サブフォルダ含む":scan.folder?"直下のみ":"ファイル",opts,
        ()=>call("extract",{...opts,scanned:true}),d=>[count,d.failed?"失敗":d.files.length<count?"一部成功":d.warnings.length?"要確認":"成功"])
    }
    const languages=new Map(),file=select(data.files.map((f,i)=>(i+1)+" / "+data.files.length+"　"+f.name)),area=stack();
    const save=(html,drop,item)=>officeExport(html?"HTML出力":"全ファイル出力",d=>call("extractSave",{...d,item,html}),
      {html,drop,office:data.office,folder:data.fallback,name:html?data.htmlName:data.outputName});
    let latest=0,current;
    const sizes=new Map();
    function grip(box){
      const grid=box.querySelector(".rv-wrap");if(!grid)return;
      const bar=el("div","extractGrip"),key=current.page;
      bar.setAttribute("role","separator");bar.tabIndex=0;bar.setAttribute("aria-label","一覧の高さ");
      const change=h=>{
        const px=Math.round(Math.min(innerHeight*.6,Math.max(70,h)));
        sizes.set(key,px);grid.style.height=px+"px";bar.setAttribute("aria-valuenow",px)
      };
      if(sizes.has(key))change(sizes.get(key));
      bar.onpointerdown=e=>{
        if(e.button)return;
        const start=e.clientY,height=grid.offsetHeight;bar.setPointerCapture(e.pointerId);
        bar.onpointermove=m=>change(height+m.clientY-start)
      };
      bar.onlostpointercapture=()=>bar.onpointermove=null;
      bar.onkeydown=e=>{
        if(e.key==="ArrowUp"||e.key==="ArrowDown"){e.preventDefault();change(grid.offsetHeight+(e.key==="ArrowUp"?-10:10))}
      };
      box.append(bar)
    }
    file.onchange=async(event)=>{
      const item=file.selectedIndex,token=++latest;
      if(event!=="search")find.reset();
      const files=await call("contents",{item,scope:"metadata"});
      if(token!==latest)return;
      const view=el("div","rv officePreview extractViewer"),paths=data.files[item].paths.map(p=>p.replaceAll("\\","/"));
      const visible=Object.create(null);
      let ticket=0;
      const app=current={paths,item,split:grip,page:current?.page||0,tab:current?.tab||0,tabBar,project:el("div","row extractProject"),
        sheets:()=>call("contents",{item,scope:"sheets"}),
        async preview(detail,path){
          const id=++ticket,index=paths.indexOf(path),hit=app.hit;
          app.current=index;app.hit=null;
          detail.replaceChildren(muted("読み込み中…"));
          try{
            if(index<0)throw Error("ファイルが見つかりません。");
            const {body,limited}=await call("file",{item,index,preview:true});
            if(id!==ticket||token!==latest||!view.contains(detail))return;
            for(const key of Object.keys(visible))delete visible[key];
            visible[path]=body;
            ReportUI.preview(detail,body);
            const bar=detail.querySelector(".rv-bar"),copy=[...bar.querySelectorAll("button")].at(-1);
            if(limited){
              bar.append(muted("表示上限に達しました。全文はコピーできます。"));
              copy.onclick=async()=>{
                try{await call("clipboard",{text:await call("file",{item,index})})}catch(e){fail(e)}
              }
            }
            if(!hit||hit.index!==index)return;
            const pre=detail.querySelector("pre"),lines=pre.querySelectorAll(".ln"),label=lines[hit.line-1];
            if(!label)return;
            const range=document.createRange();range.setStartAfter(label);
            if(lines[hit.line])range.setEndBefore(lines[hit.line]);else range.setEnd(pre,pre.childNodes.length);
            range.deleteContents();
            const chars=Array.from(hit.text),mark=el("mark","",chars.slice(hit.a,hit.b).join(""));
            range.insertNode(el("span","",chars.slice(0,hit.a).join(""),mark,chars.slice(hit.b).join(""),"\n"));
            requestAnimationFrame(()=>mark.scrollIntoView({block:"center",inline:"nearest"}))
          }catch(error){if(id===ticket)detail.replaceChildren(muted(error.message))}
        }};
      area.replaceChildren(view);
      showExtractedFiles(view,[{name:data.files[item].name,files}],app);
      find.project.replaceChildren(app.project);
      officePreview(view,visible,languages);
      enter(view)
    };
    const find=officeFind("抽出結果を横断検索",false,(query,single)=>{
      if(single&&(current.current==null||current.current<0))return [];
      return call("findExtract",{...query,...(scope.selectedIndex===2?{}:{item:current.item}),...(single?{index:current.current}:{})})
    },async([i,index,path],line,text,a,b)=>{
      if(current.item!==i){
        file.selectedIndex=i;await file.onchange("search");
        if(current.item!==i)return
      }
      current.hit={index,line,text,a,b};
      current.reveal(path)
    });
    const scope=find.querySelector("select");
    if(data.files.length>1)scope.add(new Option("すべての抽出対象"));
    await file.onchange();
    const multi=data.files.length>1;
    const head=row(multi?file:el("span","filename",data.files[0].name),multi&&ib("arrow-down","次のファイルへ",()=>{
      file.selectedIndex=(file.selectedIndex+1)%data.files.length;return file.onchange()
    }),space(),multi&&outputButton("選択分を出力",drop=>save(false,drop,file.selectedIndex)),
      outputButton("全ファイル出力",drop=>save(false,drop)),outputButton("HTML出力",drop=>save(true,drop),true),
      btn("クリア",()=>{result.replaceChildren();tabsEl.show(0);return call("clear",{group:"extract"})}));
    head.classList.add("officeActions");
    result.replaceChildren(card(head,find,data.warnings.length?code(data.warnings.join("\n")):null,area));
    tabsEl.show(1);toast("抽出結果："+data.files.length+"ファイル"+(data.warnings.length?"　要確認 "+data.warnings.length+"件":""),data.warnings.length?"WARNING":"INFO")
  });
  const formats=el("div","formats");
  for(const name of ["Excel","Word","Access"])formats.append(row(el("b","",name),...init.extensions[name].map(ext=>el("span","",ext))));
  let timer;
  src.box.oninput=()=>{
    clearTimeout(timer);
    const paths=src.box.value;
    timer=setTimeout(async()=>{
      const types=await call("extractTypes",{paths});
      if(src.box.value===paths)formats.querySelectorAll("span").forEach(x=>x.classList.toggle("match",types.includes(x.textContent.toLowerCase())))
    },180)
  };
  officeKey([src.box],()=>show(false));officeKey([load.box],()=>show(true));
  src.append(formats,restored,row(sheets,recursive,space(),primary("抽出を実行",()=>show(false))));
  load.append(end(primary("読み込む",()=>show(true))));setup.append(src,load);
  result.append(muted("抽出を実行するか、保存済みの結果を読み込んでください。"));
  historyPanel("extract",hist,(o,execute)=>{
    src.box.value=o.paths;src.box.oninput();sheets.box.checked=o.startup?prefs.シートを含む:o.sheets;recursive.box.checked=!!o.recursive;
    recursive.hidden=!o.folder;restored.hidden=!!o.startup;tabsEl.show(0);if(execute)return show(false)
  });
  return tabsEl
}
function comparePage(){
  const t=tabs("ファイル・フォルダ比較","SQLオブジェクト比較","テキスト比較","履歴"),[files,sql,text,hist]=t.panels;
  const src=pathCard("比較するファイル・フォルダ",true,"比較する対象を1行に1件ずつ入力、またはドロップ");
  src.box.rows=5;
  const partial=check("ファイル名の部分一致を許可",true);
  const partialHelp="同じ階層で完全一致を優先します。拡張子が同じで、短いほうの名前が4文字以上かつ長いほうに含まれる場合も候補にします。Officeファイルの末尾の _bk は4文字未満でも許可します。";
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
  mode.title="自動：対応するOfficeファイルはVBAや設定を比較します。\nOfficeファイル：対応するOfficeファイルのみ比較します。\n通常ファイル：Officeファイルもバイナリとして比較します。";
  const load=pathCard("保存した比較を読み込む",false,"比較HTMLまたは比較結果フォルダ"),fileOut=stack(),textOut=stack();
  const restored=restoredOptions(()=>{sheets.box.checked=prefs.シートを含む;ignore.box.checked=prefs.VBA保存差分を無視});
  window.addEventListener("preferences",()=>{if(restored.hidden)restored.reset()});
  const backTo=btn("結果に戻る",()=>switchView(true));backTo.hidden=true;
  function switchView(result){
    src.hidden=load.hidden=result;fileOut.hidden=!result;backTo.hidden=!fileOut.childElementCount;
    files.scrollTop=0
  }
  t.showInput=()=>switchView(false);
  const restoreNotes=new Map(),windows=new Set(),settingsByPair=new Map(),collapsed=new Set(),handlers=new Map();
  const onWindowEvent=e=>handlers.get(e.detail.detachedEvent)?.(e.detail).catch(fail);
  const onClose=e=>forgetWindow(String(e.detail));
  function forgetWindow(id){
    windows.delete(id);handlers.delete(id);
    restoreNotes.get(id)?.();restoreNotes.delete(id);
    if(!windows.size){
      document.removeEventListener("detachedClosed",onClose);
      document.removeEventListener("detachedEvent",onWindowEvent)
    }
  }
  async function showWindow(options){
    const id=options.syncId;
    if(!windows.size){
      document.addEventListener("detachedClosed",onClose);
      document.addEventListener("detachedEvent",onWindowEvent)
    }
    windows.add(id);
    try{return await call("detach",options)}
    catch(error){forgetWindow(id);throw error}
  }
  function clearWindows(prefix){
    for(const id of windows)if(id.startsWith(prefix)){post("detachClose",{syncId:id});forgetWindow(id)}
  }
  const noteAreaState={files:{},text:{}};
  function render(data,dest){
    const editing=dest===text,out=editing?textOut:fileOut,scope=editing?"text":"files";
    const request=(op,args)=>call(op,{...args,textScope:editing});
    const labels=data.files.map((path,i)=>{
      const name=path.split(/[\\/]/).pop(),duplicate=data.files.filter(p=>p.split(/[\\/]/).pop()===name).length>1;
      return (i+1)+". "+(duplicate?path:name)
    });
    const left=select(labels),right=select([]),all=check("同一を含む",editing),view=stack(),detail=stack(),list=stack();
    left.disabled=data.legacy;
    const dateLeft=muted(""),dateRight=muted(""),summary=muted(""),notes=stack(),syncId=scope+"-notes";
    const state=select(["全状態"]),order=select(["名前（昇順）","名前（降順）","更新が新しい順","更新が古い順","サイズが大きい順","サイズが小さい順"]);
    const menu=row(),notePanel=el("details","officeNotes",el("summary","","コメント一覧"),notes);
    officeNotesArea(notePanel,notes,noteAreaState[scope]);
    let sources,allowed,visible=[],selected=null,ticket=0,tree,settings,activeDetail;
    const ids=i=>scope+"-"+data.pair.join("-")+"-"+i;
    async function visit(i,pos,edit,windowId){
      if(active||topDialog()||!out.contains(view))return;
      openPage("compare");t.show(editing?2:0);
      if(!editing)switchView(true);
      await jump(i,pos);
      if(edit)await activeDetail?.edit(pos,windowId)
    }
    function listenDiff(i,rows){
      const id=ids(i),pair=data.pair.slice(),pref=settings[i];
      handlers.set(id,async ({action,index,position})=>{
        if(action==="changes"){
          pref.changes=!!index;
          if(ids(i)===id&&selected===i)activeDetail?.syncChanges(!!index);
          return
        }
        if(active||topDialog()||!out.contains(view))return;
        if(ids(i)!==id){
          data=await match(await request("pair",{pair}));
          selected=i;await initPair()
        }
        if(position){
          const {column,...pos}=position;
          if(column==null)return visit(i,pos,true,id);
          const row=rows[pos.line-1];
          const matches=data.notes[i].filter(({pos:p})=>{
            const n=pos.side==="diff"?{diff:pos.line,old:row?.[1],new:row?.[2]}[p.side]:p.side===pos.side&&pos.line;
            return n&&p.line<=n&&n<=(p.end_line??p.line)&&
              (p.line!==n||column>=(p.start_column??0))&&(p.end_line!==n||column<p.end_column)
          });
          const pick=matches.length<2?0:await call("chooseDetached",{syncId:id,labels:matches.map(commentLabel)});
          if(pick==null||pick<0||!windows.has(id)||id!==ids(i))return;
          return visit(i,matches[pick]?.pos||pos,true,id)
        }
        await visit(i,{side:"diff",line:index+1},action==="comment",id)
      })
    }
    async function detachedLayout(i,rows){
      const name=data.details[i].name,language=settings[i].language||"";
      const [layout,syntax]=await Promise.all([request("diffLayout",{index:i}),call("syntax",{name,rows,language})]);
      return {pairs:layout.pairs,highlights:layout.highlights,spans:syntax.spans,light:init.light,darkColors:init.dark}
    }
    const detach=async i=>{
      const id=ids(i);
      if(windows.has(id)){post("detachClose",{syncId:id});forgetWindow(id);return}
      const rows=await request("diff",{index:i});
      if(id!==ids(i)||!out.contains(view))return;
      const layout=await detachedLayout(i,rows);
      if(id!==ids(i)||!out.contains(view))return;
      listenDiff(i,rows);
      await showWindow({kind:"diff",syncId:id,title:data.diffs[i][0],rows,...layout,changes:settings[i].changes,dark:body.classList.contains("dark")})
    };
    const entries=()=>data.notes.flatMap((v,i)=>v.map(note=>({...note,index:i}))).sort((a,b)=>
      a.index-b.index||a.pos.line-b.pos.line||(a.pos.start_column||0)-(b.pos.start_column||0)||a.pos.side.localeCompare(b.pos.side));
    const commentRows=()=>entries().map(({pos,note})=>["コメント",pos.side==="old"?pos.line:"",pos.side==="new"?pos.line:"",pos.path+" "+pos.line+"　"+note.user_id+"　"+note.text]);
    function drawNotes(){
      const values=entries();notePanel.hidden=!values.length||windows.has(syncId);
      restoreNotes.set(syncId,()=>{notePanel.hidden=!entries().length});
      const listenNotes=()=>handlers.set(syncId,async ({action,index})=>{
        const entry=entries()[index];if(entry)await visit(entry.index,entry.pos,action==="comment",syncId)
      });
      if(windows.has(syncId))listenNotes();
      notes.replaceChildren(...values.map(({pos,note,index})=>row(btn(pos.path+" "+pos.line,()=>jump(index,pos)),muted(note.user_id+"　"+note.created_at),
        btn(note.text,async()=>{await jump(index,pos);activeDetail?.edit(pos)},"ghost"))),
        btn("コメントを別窓で表示／本体へ戻す",()=>{
          listenNotes();
          if(windows.has(syncId)){post("detachClose",{syncId});forgetWindow(syncId);return}
          notePanel.hidden=true;
          return showWindow({kind:"notes",title:"コメント一覧",syncId,dark:body.classList.contains("dark"),changes:false,rows:commentRows()})
        }));
      if(windows.has(syncId))post("detachUpdate",{syncId,rows:commentRows(),changes:false})
    }
    async function pick(i){
      selected=i;tree?.select(i);
      const token=++ticket,rows=await request("diff",{index:i});
      if(token!==ticket||!out.contains(view))return;
      const pref=settings[i],meta=data.details[i],id=ids(i);
      const refreshWindow=async()=>{
        if(!windows.has(id))return;
        const layout=await detachedLayout(i,rows);
        if(!windows.has(id)||token!==ticket||!out.contains(view))return;
        listenDiff(i,rows);post("detachUpdate",{syncId:id,rows,...layout,changes:pref.changes})
      };
      refreshWindow().catch(fail);
      const panel=comparisonDetail(rows,i,meta.name,request,{...pref,editing,sheet:meta.sheet,entries:data.notes[i],syncId:id,
        reveal:(row,hit)=>(row[1]?oldEdit:newEdit).frame.goTo(row[1]||row[2],hit),
        next:async()=>{
          if(editing||visible.length<2)return false;
          const n=visible.indexOf(i);
          for(let step=1;step<visible.length;step++){
            const index=visible[(n+step)%visible.length];
            if(data.diffs[index][1]!=="同一"){await pick(index);return true}
          }
          return false
        },
        onChanges:v=>{pref.changes=v;refreshWindow().catch(fail)},
        onLanguage:v=>{pref.language=v;refreshWindow().catch(fail);if(editing&&v)language.value=v},
        paint:editing?(layout,tokens,notes,hits)=>{
          if(!out.contains(view)||ticket!==token)return;
          oldEdit.frame.paint(rows,layout,tokens,"old",notes,hits);
          newEdit.frame.paint(rows,layout,tokens,"new",notes,hits)
        }:null,
        detach:()=>detach(i),
        updateNotes:items=>{data.notes[i]=items;panel.onNotes?.();drawNotes();if(!editing)buildTree()}
      });
      activeDetail=panel;if(editing)textDetail=panel;
      const heading=muted(data.diffs[i][0]);
      heading.classList.add("diffText");
      const fileNote=()=>{
        const note=data.notes[i].find(item=>item.pos.side==="file");
        if(note)heading.dataset.note=note.note.user_id+"　"+note.note.text;
        else delete heading.dataset.note
      };
      fileNote();panel.onNotes=fileNote;
      heading.classList.toggle("pinnedNote",pref.pins.has("file"));
      heading.onclick=()=>{
        if(heading.classList.toggle("pinnedNote"))pref.pins.add("file");else pref.pins.delete("file")
      };
      heading.oncontextmenu=e=>{
        e.preventDefault();
        const dlg=modal(data.diffs[i][0],stack(
          btn("ファイル自体にコメント",()=>{dlg.close();return panel.edit({side:"file",line:1})}),
          btn("別ウィンドウで開く／本体へ戻す",()=>{dlg.close();return detach(i)})))
      };
      detail.replaceChildren(...[!editing&&heading,meta.notice&&muted(meta.notice),panel].filter(Boolean));
      return panel
    }
    async function jump(index,pos,hits={}){
      if(!visible.includes(index)){visible.push(index);buildTree()}
      const panel=await pick(index);
      panel?.jump(pos,hits)
    }
    function buildTree(){
      if(editing)return;
      tree=officeTree(visible.map(i=>({index:i,name:data.diffs[i][0],state:data.diffs[i][1],notes:data.notes[i]})),
        data.details,selected,collapsed,pick,async i=>{
          const panel=await pick(i);if(!panel)return;
          const dlg=modal(data.diffs[i][0],stack(btn("別ウィンドウで開く／本体へ戻す",()=>{dlg.close();return detach(i)}),
            btn("ファイル自体にコメント",()=>{dlg.close();return panel.edit({side:"file",line:1})})))
        });
      list.replaceChildren(tree)
    }
    function draw(){
      const selectedSource=i=>allowed.has(data.sources[i][0]);
      const changed=data.diffs.filter(([,s])=>s!=="同一").length;
      summary.textContent=(data.legacy?"保存済み差分　":"")+"差分のあるファイル "+changed+" 件 / 全 "+data.diffs.length+" 件";
      visible=data.diffs.flatMap(([,s],i)=>selectedSource(i)&&(state.selectedIndex?s===state.value:all.box.checked||s!=="同一"||data.notes[i].length)?[i]:[]);
      visible.sort((a,b)=>{
        const i=order.selectedIndex,k=Math.floor(i/2);
        const l=data.sources[a][k],r=data.sources[b][k];
        if(l==null||r==null)return (l==null)-(r==null);
        return (k===2?l-r:String(l).localeCompare(String(r),"ja",{numeric:true}))*(i%2===0?1:-1)*(k===0?1:-1)
      });
      find.reset();drawNotes();buildTree();
      if(visible.length&&!data.failed)return pick(visible.includes(selected)?selected:visible[0]);
      ++ticket;selected=null;detail.replaceChildren(muted(data.failed?"比較できません。「ファイル別の処理結果」を確認してください。":"表示する差分はありません。"))
    }
    const find=officeFind("差分を横断検索",true,(q,single)=>request("findDiff",{...q,visible:single?(selected==null?[]:[selected]):data.diffs.flatMap((_,i)=>allowed.has(data.sources[i][0])?[i]:[])}),
      (i,n,text,a,b,found)=>{
        const hits={};for(const [k,line,,x,y] of found)if(k===i)(hits[line]??=[]).push([x,y]);
        return jump(i,{side:"diff",line:n},hits)
      });
    function initPair(){
      const [a,b]=data.pair;
      left.selectedIndex=a;right.replaceChildren();
      for(const [i,label] of labels.entries())if(!data.legacy||data.targets.includes(i))right.add(new Option(label,String(i)));
      right.value=String(b);left.title=data.files[a];right.title=data.files[b];
      dateLeft.textContent=data.timestamps[a]||"—";dateRight.textContent=data.timestamps[b]||"—";
      const ages=[dateLeft,dateRight];
      ages.forEach((v,i)=>{v.className="muted";if(data.timestamps[a]&&data.timestamps[b]&&data.timestamps[a]!==data.timestamps[b])v.classList.add(v.textContent<ages[1-i].textContent?"older":"newer")});
      state.options.length=1;
      for(const s of new Set(data.diffs.map(v=>v[1])))state.add(new Option(s,s));
      sources=new Set(data.sources.map(v=>v[0]));allowed=new Set(sources);
      menu.replaceChildren(state,order,officeSources(data.sources,allowed,draw),all);
      const key=scope+data.pair.join();
      if(editing||!settingsByPair.has(key))settingsByPair.set(key,data.details.map(meta=>({pins:new Set(),changes:editing?false:meta.table?prefs.表の差分のみ:prefs.コードの差分のみ,language:editing?language.value:""})));
      settings=settingsByPair.get(key);
      return draw()
    }
    const change=async()=>{
      const a=left.selectedIndex;let b=+right.value;
      if(a===b)b=(a+1)%data.files.length;
      data=await match(await request("pair",{pair:[a,b]}));selected=null;await initPair()
    };
    left.onchange=right.onchange=change;all.box.onchange=state.onchange=order.onchange=draw;
    const swap=ib("right-left","入れ替え",()=>{const a=left.selectedIndex;left.selectedIndex=+right.value;right.value=String(a);return change()});
    swap.disabled=data.legacy;
    const save=(html,drop,only=false)=>{
      const showAll=all.box.checked;
      return officeExport(html?"比較HTMLの出力":"比較結果の出力",async d=>{
        if(editing)await compareText(true);
        const languages=editing?{}:Object.fromEntries(data.details.map((v,i)=>[v.name,settings[i].language]));
        return request("compareSave",{...d,html,showAll,selected,languages,...((only||d.filtered)?{visible}:{})})
      },{drop,html,asFile:html,office:data.office,folder:editing?"":data.fallback,name:html?data.htmlName:data.outputName,
        visible:editing?null:visible.length,filterActive:allowed.size!==sources.size||!!state.selectedIndex})
    };
    const operations=row(!editing&&btn("設定画面へ戻る",()=>switchView(false)),!editing&&btn("再比較",()=>start()),
      !editing&&btn("ファイル別の処理結果",()=>showWindow({kind:"status",syncId:"files-status",title:"ファイル別の処理結果",
        rows:data.statuses,changes:false,dark:body.classList.contains("dark")})),
      data.folder&&btn("出力フォルダを開く",()=>call("folder",{path:data.folder})),
      !editing&&btn("クリア",()=>clearFiles()),space(),!editing&&outputButton("全ファイル出力",drop=>save(false,drop)),
      !editing&&outputButton("表示分をHTML出力",drop=>save(true,drop,true)),outputButton("HTML出力",drop=>save(true,drop),true));
    operations.classList.add("officeActions");menu.classList.add("officeActions");
    const pairRow=row(left,dateLeft,swap,right,dateRight);pairRow.classList.add("officeSummary");
    view.append(editing?detail:officeSplit(list,detail));
    out.replaceChildren(card(operations,!editing&&summary,!editing&&pairRow,!editing&&menu,find,
      data.notices.length?code(data.notices.join("\n")):null,view,notePanel));
    if(!editing)switchView(true);
    return initPair()
  }
  async function clearFiles(){
    clearWindows("files");settingsByPair.clear();collapsed.clear();fileOut.replaceChildren();switchView(false);
    return call("clear",{group:"files"})
  }
  function start(loadFile=false){
    return run("比較",async()=>{
      const options={partial:partial.box.checked,paths:(loadFile?load:src).box.value,mode:mode.value,sheets:sheets.box.checked,ignore:ignore.box.checked};
      const data=loadFile?await call("compareLoad",options):await withHistory("compare",mode.value,options,
        async()=>match(await call("compare",options)),d=>historyState(d.statuses.map(v=>v[1])));
      clearWindows("files");settingsByPair.clear();collapsed.clear();
      await render(data,files);
      if(!data.failed&&!data.diffs.some(v=>v[1]!=="同一")&&!data.details.some(v=>v.notice))modal("比較結果",muted("差分はありませんでした。"))
    })
  }
  officeKey([src.box],()=>start());officeKey([load.box],()=>start(true));
  const controls=row(withHelp(mode,"自動ではOfficeファイルからVBAや設定を抽出し、その他のファイルも比較します。\nOfficeファイルでは対応形式だけを比較します。\n通常ファイルではOfficeファイルをバイナリとして扱います。"),sheets,ignore,withHelp(partial,partialHelp),space(),btn("クリア",()=>{src.box.value="";partial.box.checked=true;restored.reset()}),backTo,primary("比較を実行",()=>start()));
  controls.classList.add("officeActions");src.append(restored,controls);
  load.append(end(primary("読み込む",()=>start(true))));files.append(src,load,fileOut);switchView(false);
  const before=input("変更前のテキストを入力または貼り付け","",true),after=input("変更後のテキストを入力または貼り付け","",true);
  before.rows=after.rows=11;before.className=after.className="mono";
  const language=languageSelect(init.languages,"プレーンテキスト");
  const oldEdit=officeEditor(before,"変更前"),newEdit=officeEditor(after,"変更後");
  let pending,textDetail,continueText=false,revision=0,queue=Promise.resolve();
  for(const [field,editor,side] of [[before,oldEdit,"old"],[after,newEdit,"new"]]){
    editor.frame.edit=async()=>{
      const pos=textPosition(field,side);
      await compareText();textDetail?.edit(pos)
    }
  }
  function compareText(force=false){
    clearTimeout(pending);
    const ticket=++revision,snapshot={before:before.value,after:after.value,language:language.value};
    const compare=async()=>{
      if(!force&&ticket!==revision)return;
      const data=await call("text",{textScope:true,...snapshot,continueText});
      continueText=true;
      if(!force&&ticket===revision)await render(data,text)
    };
    queue=queue.catch(()=>{}).then(compare);return queue
  }
  before.oninput=after.oninput=language.onchange=()=>{
    ++revision;clearTimeout(pending);
    pending=setTimeout(()=>{if(!before.composing&&!after.composing)compareText().catch(fail)},180)
  };
  for(const field of [before,after]){
    field.oncompositionstart=()=>field.composing=true;
    field.oncompositionend=()=>{field.composing=false;field.oninput()}
  }
  const following=new WeakMap();
  for(const [src,dst] of [[before,after],[after,before]])src.onscroll=()=>{
    if(following.get(src)===src.scrollTop){following.delete(src);return}
    following.delete(src);
    const next=Math.min(src.scrollTop,Math.max(0,dst.scrollHeight-dst.clientHeight));
    if(dst.scrollTop!==next){dst.scrollTop=next;following.set(dst,dst.scrollTop)}
  };
  const textSave=drop=>officeExport("テキスト出力",async d=>{
    const args={...d,before:before.value,after:after.value,language:language.value};
    const replace=await call("textFiles",{...args,preview:true});
    if(Object.keys(replace).length&&!await confirmAction("上書きする","次のファイルを上書きしますか？\n"+Object.keys(replace).join("\n")))return;
    return call("textFiles",{...args,replace})
  },{drop,full:false});
  text.append(card(el("div","officeEdit",oldEdit,newEdit),
    end(language,outputButton("変更前後を出力",textSave),
      btn("クリア",async()=>{clearTimeout(pending);++revision;await queue.catch(()=>{});clearWindows("text");continueText=false;textDetail=null;oldEdit.frame.reset();newEdit.frame.reset();before.value=after.value="";textOut.replaceChildren();return call("clear",{group:"text"})}),
      primary("テキストを比較",()=>run("比較",()=>compareText())))),textOut);
  sql.append(sqlForm("compare"));
  historyPanel("compare",hist,(o,execute)=>{
    src.box.value=o.paths;partial.box.checked=o.partial??true;mode.value=o.mode||"自動";sheets.box.checked=o.startup?prefs.シートを含む:o.sheets??prefs.シートを含む;ignore.box.checked=o.startup?prefs.VBA保存差分を無視:o.ignore??prefs.VBA保存差分を無視;
    restored.hidden=!!o.startup||o.sheets===undefined;switchView(false);t.show(0);
    if(o.load){load.box.value=o.load;return start(true)}else if(o.run||execute)return start()
  });
  return t
}
function searchPage(){
  const t=tabs("条件","結果","履歴"),[setup,result,hist]=t.panels;
  const mode=select(["フォルダ指定","フルパス指定"]),src=pathCard("検索対象",true),keyword=input("検索語"),kind=select(["すべて","VBAコード","名前定義一覧","参照設定","条件付きコンパイル引数","フォーム情報","保護情報","入力情報","プロジェクト情報","モジュール一覧","SHA256","実行ログ"]);
  const recursive=check("サブフォルダを含める"),dirs=input("除外フォルダ名","",true),exclude=input("除外ファイル名","",true);
  const conditions=stack(recursive,el("div","split half",stack("除外フォルダ名",dirs),stack("除外ファイル名",exclude)));
  dirs.placeholder=exclude.placeholder="1行に1件";
  const folder=input("検索結果の保存先",prefs.保存先,true),splitByType=check("モジュール別テキストファイル生成"),log=check("詳細ログを保存する");
  let pattern;
  const restored=restoredOptions(()=>{pattern=null});
  officePathInput(folder);
  mode.onchange=()=>{
    conditions.hidden=!!mode.selectedIndex;src.box.rows=mode.selectedIndex?5:2;
    src.box.placeholder=mode.selectedIndex?"フルパスを1行に1件入力、またはドロップ":"検索フォルダを指定してください。"
  };
  mode.onchange();
  src.box.oninput=()=>{if(!mode.selectedIndex&&src.box.value.trim().split("\n").length>1){mode.selectedIndex=1;mode.onchange()}};
  window.addEventListener("preferences",e=>{if(folder.value===e.detail.保存先)folder.value=prefs.保存先});
  t.firstChild.children[2].disabled=true;
  const go=()=>run("検索",async()=>{
    const opts={paths:src.box.value,keyword:keyword.value,kind:kind.value,folder:mode.selectedIndex===0,recursive:!mode.selectedIndex&&recursive.box.checked,
      output:folder.value,name:pattern||prefs.検索フォルダ名,split:splitByType.box.checked,log:log.box.checked,
      dirs:mode.selectedIndex?"":dirs.value,exclude:[dirs.value.split("\n"),exclude.value.split("\n")]};
    if(!opts.output.trim())return "出力先フォルダを指定してください。";
    if(!opts.keyword.trim())return "検索キーワードを入力してください。";
    const data=await withHistory("search",mode.value,opts,
      ()=>call("search",{...opts,exclude:opts.folder?exclude.value:""}),d=>historyState(d.files.map(f=>f.status)));
    const results=tabs("一致箇所","ファイル別の処理結果"),detail=el("div","rv officePreview"),header=muted(""),area=el("div","rv");
    const table=resultGrid(["ファイル","種類","場所","抜粋"],data.matches.map(m=>[m.path.split(/[\\/]/).pop(),m.kind,m.location,String(m.value).slice(0,240)]),selectHit);
    function selectHit(i){
      const m=data.matches[i];if(!m){header.textContent="";area.replaceChildren();return}
      header.textContent=m.path+"　"+m.kind+" · "+m.location;
      ReportUI.preview(area,m.value,"",m.kind==="VBAコード"?"vba":"");
      officePreview(area,{[m.location]:m.value})
    }
    detail.append(header,area);results.panels[0].append(table,detail);
    results.panels[1].append(resultGrid(["ファイル","状態","理由"],data.files.map(f=>[f.path,f.status,f.diagnostic])));
    result.replaceChildren(card(row(title("一致箇所　"+data.count+" 件"),space(),
      btn("結果を閉じる",()=>{result.replaceChildren();t.show(0);t.firstChild.children[2].disabled=true;return call("clear",{group:"search"})}),
      btn("保存先を開く",()=>call("folder",{path:data.output})),primary("TSV出力",()=>saveDialog("TSV出力",d=>call("tsv",d),false))),results));
    t.firstChild.children[2].disabled=false;t.show(1);
    if(data.files.some(f=>f.status!=="成功"))return "検索できなかったファイルがあります。処理結果を確認してください。"
  });
  keyword.onkeydown=e=>{if(e.key==="Enter"&&!e.ctrlKey&&!e.isComposing)go()};
  officeKey([keyword,src.box,dirs,exclude,folder],go);
  src.prepend(row("入力方式",mode));src.append(conditions,row(keyword,kind),restored);
  setup.append(src,card(title("出力設定"),row(folder,btn("参照…",async()=>folder.value=await call("pick",{mode:"folder"})||folder.value)),row(...officeOutputOptions(splitByType,log),space(),primary("検索を実行",go))));
  historyPanel("search",hist,(o,execute)=>{
    src.box.value=o.paths;keyword.value=o.keyword||"";kind.value=o.kind||"すべて";folder.value=o.output||prefs.保存先;
    mode.selectedIndex=o.folder?0:1;mode.onchange();pattern=o.startup?null:o.name;restored.hidden=!!o.startup;
    restored.firstChild.textContent=pattern?"検索フォルダ名　"+pattern:"履歴の設定を使用中です。";
    recursive.box.checked=o.recursive??false;splitByType.box.checked=o.split;log.box.checked=o.log;
    dirs.value=o.exclude?.[0].join("\n")||"";exclude.value=o.exclude?.[1].join("\n")||"";t.show(0);
    if(execute)return go()
  });
  return t
}

window.addEventListener("keydown",e=>{
  if(!(e.ctrlKey&&e.key.toLowerCase()==="f"))return;
  const scope=topDialog()||pages[page];if(!scope)return;
  const find=scope.querySelector(".extractFind");
  if(find&&!find.closest("[hidden]")){e.preventDefault();find.openSearch();return}
  const sql=[...scope.querySelectorAll(".sqlBrowser")].find(x=>!x.closest("[hidden]"));
  if(sql){e.preventDefault();sql.openSearch();return}
  const target=[...scope.querySelectorAll('input[placeholder*="検索"],input[placeholder="絞り込み"]')]
    .filter(x=>!x.closest("[hidden]")).sort((a,b)=>Number(b.placeholder.includes("横断"))-Number(a.placeholder.includes("横断")))[0];
  if(target){e.preventDefault();const details=target.closest("details");if(details)details.open=true;target.focus();target.select()}
});
async function boot(){
  init=await call("init");prefs=init.settings;
  $(".cancel").onclick=e=>{e.target.disabled=true;post("cancel");status("中止を要求しました…")};
  sidebar=makeSidebar();
  // WM_NCHITTEST と同じ順で、WebView の内側にリサイズ領域を置く。
  ["w","e","n","nw","ne","s","sw","se"].forEach((dir,i)=>{
    const edge=el("div","windowEdge "+dir);
    edge.style.cursor=dir+"-resize";
    edge.onmousedown=e=>{if(!e.button){e.preventDefault();post("resize",{edge:10+i})}};
    body.append(edge)
  });
  const bar=$("#actions"),bell=ib("bell","通知履歴",notices.toggle),max=ib("window-maximize","最大化",()=>post("max"));
  max.classList.add("maximize");bell.classList.add("bell");
  bar.append(ib("chevron-left","戻る",()=>route.go(true)),ib("chevron-right","進む",()=>route.go(false)),bell,
    ib("minus","最小化",()=>post("min")),max,ib("xmark","閉じる",requestHide));
  bar.lastChild.classList.add("close");
  for(const node of [$("header"),$("#sidebar .brand")]){
    node.onmousedown=e=>{if(!e.button&&!e.target.closest("button"))post(e.detail===2?"max":"drag")};
  }
  theme();openPage(init.start.page||"extract");
  new ResizeObserver(heading).observe($("header"));
  if(init.start.paths||init.start.load||page==="compare"&&init.start.mode)
    replay[page]?.({sheets:prefs.シートを含む,recursive:true,ignore:prefs.VBA保存差分を無視,...init.start,startup:true},init.start.run);
  requestAnimationFrame(()=>anchor("ready"));
  if(init.warning)await restoreSettings();
  preparePages();installUpdates()
}
