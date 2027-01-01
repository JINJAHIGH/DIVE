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
function status(text){$("#status").textContent=text}
function toast(text,error=false){
  status(text);const el=$("#toast");if($("dialog[open]"))$("dialog[open]:last-of-type")?.append(el);else body.append(el);clearTimeout(timer);el.hidden=false;el.textContent=text;el.classList.toggle("error",error);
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
bridge.addEventListener("message",({data})=>{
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
    svg.setAttribute("viewBox","0 0 28 28");
    svg.replaceChildren($("#logo path").cloneNode(true));
    return;
  }
  if(["xp","win7"].includes(theme)&&init.classic[key]){
    const id="paint"+(++seq);
    const colors={...init.colors};
    if(theme==="win7")Object.assign(colors,{blue:["#def8ff","#1269b9"],green:["#daffad","#009550"],paper:["#fff","#b3d5ef"]});
    const defs=Object.entries(colors).map(([k,[a,b]])=>'<linearGradient id="'+id+k+'" x2="0" y2="1"><stop stop-color="'+a+'"/><stop offset=".46" stop-color="'+a+'"/><stop offset=".52" stop-color="'+b+'" stop-opacity=".73"/><stop offset="1" stop-color="'+b+'"/></linearGradient>').join("");
    svg.setAttribute("viewBox","-1 -1 34 34");
    svg.innerHTML="<defs>"+defs+"</defs>"+init.classic[key].replaceAll("url(#","url(#"+id);
  }else{
    const [,w,h,path]=init.icons[key]||["",24,24,"M2 5a10 4 0 1 0 20 0 10 4 0 1 0-20 0M2 8v4c0 5 20 5 20 0V8c-4 5-16 5-20 0M2 15v4c0 5 20 5 20 0v-4c-4 5-16 5-20 0"];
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
function columns(headers,rows){
  const table=el("table"),head=el("thead","",el("tr","",...headers.map(h=>el("th","",h)))),tbody=el("tbody");
  table.append(head,tbody);
  const outer=el("div","scroll",table);
  let count=0;
  function more(){
    for(let end=Math.min(count+300,rows.length);count<end;count++){
      const r=rows[count];const tr=el("tr",r.cls||"",...r.map(v=>el("td","",v instanceof Node?v:typeof v==="object"?JSON.stringify(v):String(v??""))));
      tbody.append(tr);
    }
  }
  more();outer.onscroll=()=>{if(outer.scrollHeight-outer.scrollTop-outer.clientHeight<100)more()};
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
function diffTable(rows){
  const changes=check("差分のみ",rows.some(r=>r[0]==="項目")?prefs.表の差分のみ:prefs.コードの差分のみ),filter=input("差分を検索"),out=stack();
  function fill(){
    const data=rows.filter(([state,,,s])=>(!changes.box.checked||state!=="同一")&&String(s).toLowerCase().includes(filter.value.toLowerCase()))
      .map(([state,l,r,s])=>Object.assign([l,r,(state==="削除"?"− ":state==="追加"?"+ ":"  ")+s],{cls:state==="削除"?"minus":state==="追加"?"plus":""}));
    const grid=columns(["旧","新","内容"],data);grid.classList.add("diff");
    out.replaceChildren(data.length?grid:muted("該当する差分はありません。"));
  }
  filter.oninput=changes.box.onchange=fill;fill();return stack(row(filter,changes),out)
}
function saveDialog(label,save,full=true){
  const dir=input("保存先フォルダ",prefs.保存先),split=check("種類別にまとめる"),log=check("ログを出力");
  const choose=async()=>{dir.value=await call("pick",{mode:"folder"})||dir.value};
  const content=stack(row(dir,btn("参照…",choose)),full&&row(split,log));
  const dlg=modal(label,content,[primary("保存",()=>run("保存",async()=>{
    const path=await save({output:dir.value,split:split.box.checked,log:log.box.checked});
    dlg.close();
    if(/\.html$/i.test(path)?prefs.HTMLを開く:full&&prefs.比較フォルダを開く)await call("openSaved",{path});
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
    result.replaceChildren(card(row(file,space(),btn("全ファイル出力",()=>save(false)),primary("HTML出力",()=>save(true))),data.warnings.length?code(data.warnings.join("\n")):null,area));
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
  const mode=select(["自動","Officeファイル","通常ファイル"]),ignore=check("VBA保存差分を無視",prefs.VBA保存差分を無視),sheets=check("シートを含む",prefs.シートを含む);
  const load=pathCard("保存した比較を読み込む",false,"比較HTMLまたは比較結果フォルダ"),out=stack();
  function render(data,dest){
    out.replaceChildren();dest.append(out);
    const labels=data.files.map((path,i)=>(i+1)+"　"+path.split(/[\\/]/).pop());
    const left=select(labels),right=select(labels),all=check("同一を含む"),view=stack(),detail=stack();
    right.selectedIndex=1;
    let ticket=0;
    function draw(){
      left.title=data.files[left.selectedIndex];right.title=data.files[right.selectedIndex];
      const filtered=data.diffs.map(([name,state],index)=>({name,state,index})).filter(v=>all.box.checked||v.state!=="同一");
      detail.replaceChildren();
      view.replaceChildren(filtered.length?split(picker(filtered.map(f=>f.state+"　"+f.name),async i=>{
        const token=++ticket,rows=await call("diff",{index:filtered[i].index});
        if(token===ticket)detail.replaceChildren(comparisonDetail(rows,filtered[i].index));
      }),detail):muted("違いはありません。"))
    }
    left.className=right.className="fill";
    const change=async()=>{if(left.selectedIndex===right.selectedIndex){right.selectedIndex=(left.selectedIndex+1)%data.files.length}
      data=await call("pair",{pair:[left.selectedIndex,right.selectedIndex]});draw()};
    left.onchange=right.onchange=change;all.box.onchange=draw;
    const save=html=>saveDialog("比較結果の出力",d=>call("compareSave",{...d,html}),!html);
    out.append(card(row(title("比較結果"),space(),all,btn("全ファイル出力",()=>save(false)),primary("HTML出力",()=>save(true))),
      row(left,ib("right-left","入れ替え",()=>{const a=left.selectedIndex;left.selectedIndex=right.selectedIndex;right.selectedIndex=a;return change()}),right),
      data.notices.length?code(data.notices.join("\n")):null,view));
    draw();requestAnimationFrame(()=>{dest.scrollTop=dest.scrollHeight;enter(out)})
  }
  function start(loadFile=false){
    return run("比較",async()=>{
      const options={paths:(loadFile?load:src).box.value,mode:mode.value,sheets:sheets.box.checked,ignore:ignore.box.checked};
      const data=await call(loadFile?"compareLoad":"compare",options);
      render(data,files);if(!loadFile)await remember("compare",mode.value,options,data.files.length)
    })
  }
  src.append(row(mode,sheets,ignore,space(),btn("クリア",()=>{src.box.value="";out.remove()}),primary("比較実行",()=>start())));
  load.append(end(primary("読み込む",()=>start(true))));files.append(src,load);
  const before=input("変更前","",true),after=input("変更後","",true);
  before.rows=after.rows=11;before.className=after.className="mono";
  text.append(card(el("div","split half",stack(title("変更前"),before),stack(title("変更後"),after)),
    end(btn("クリア",()=>{before.value=after.value="";out.remove()}),primary("テキストを比較",()=>run("比較",async()=>render(await call("text",{before:before.value,after:after.value}),text))))));
  sql.append(sqlForm("compare"));
  historyPanel("compare",hist,o=>{src.box.value=o.paths;mode.value=o.mode||"自動";sheets.box.checked=o.sheets??true;ignore.box.checked=o.ignore??true;t.show(0);
    if(o.load){load.box.value=o.load;start(true)}else if(o.run)start()});
  return t
}
function searchPage(){
  const t=tabs("条件","結果","履歴"),[setup,result,hist]=t.panels;
  const src=pathCard("検索対象",true),keyword=input("検索語"),kind=select(["すべて","VBAコード","参照設定","プロジェクト","モジュール","コンパイル","その他"]);
  const recursive=check("サブフォルダを含む",true),dirs=input("除外フォルダ","",true),exclude=input("除外ファイル","",true);
  const folder=input("検索結果の保存先",prefs.保存先),split=check("種類別にまとめる"),log=check("ログを出力");
  const go=()=>run("検索",async()=>{
    const opts={paths:src.box.value,keyword:keyword.value,kind:kind.value,folder:true,recursive:recursive.box.checked,output:folder.value,
      name:"",split:split.box.checked,log:log.box.checked,dirs:dirs.value,exclude:[dirs.value.split("\n"),exclude.value.split("\n")]};
    const data=await call("search",{...opts,exclude:exclude.value});
    result.replaceChildren(card(row(title("一致箇所　"+data.count+" 件"),space(),btn("保存先を開く",()=>call("folder",{path:data.output})),
      primary("TSV出力",()=>saveDialog("TSV出力",d=>call("tsv",d),false))),
      columns(["対象","種類","場所","内容"],data.matches.map(m=>[m.path,m.kind,m.location,m.value])),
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
  body.style.setProperty("--size",prefs.画面サイズ+"pt");body.style.setProperty("--codeSize",prefs.コードサイズ+"pt");
  body.style.fontFamily=prefs.画面フォント||"";body.style.setProperty("--code",prefs.コードフォント||"Consolas,monospace");
  $("aside").classList.toggle("fold",!prefs.サイドバー固定);
  document.querySelectorAll("[data-icon]").forEach(draw);
  document.querySelectorAll(".flake").forEach(e=>e.remove());
  if(motion()&&prefs.季節テーマ==="snow")for(let i=0;i<35;i++){
    const f=el("span","flake","❄");f.style.cssText="left:"+Math.random()*100+"%;--drift:"+Math.random()*70+"px;animation-duration:"+(7+Math.random()*11)+"s;animation-delay:-"+Math.random()*15+"s;opacity:"+Math.random();body.append(f)
  }
  if(page)track($("nav"),nav[page]);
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
    const center=(origin.x+18)+"px "+(origin.y+18)+"px";
    document.documentElement.animate({clipPath:["circle(0 at "+center+")","circle(150vmax at "+center+")"]},
      {duration:450,easing:"cubic-bezier(.3,0,.2,1)",pseudoElement:"::view-transition-new(root)"});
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
  page=key;track($("nav"),nav[key]);enter(pages[key]);
  $("h1").replaceChildren(icon(names[key][1]),key==="extract"?"Officeファイル抽出":names[key][0]);
  if(!active)status("準備完了");
}
async function boot(){
  init=await call("init");prefs=init.settings;
  $(".cancel").onclick=()=>{post("cancel");status("中止を要求しました…")};
  const n=$("nav");n.append(el("i","track"));
  $(".brand").append(ib("thumbtack","サイドバーを固定",()=>persist({サイドバー固定:!prefs.サイドバー固定})));
  function link(name,key,fn,beta=false){const b=btn(icon(key),fn,"nav");b.title=name;b.append(el("span","",name));if(beta)b.append(el("small","","BETA"));return b}
  for(const [key,[label,symbol]] of Object.entries(names)){
    const b=nav[key]=link(label,symbol,()=>openPage(key),["search","git","sql"].includes(key));
    b.draggable=true;b.ondragstart=e=>e.dataTransfer.setData("text/dive",key);b.ondragover=e=>e.preventDefault();
    b.ondrop=e=>{const from=nav[e.dataTransfer.getData("text/dive")];if(from&&from!==b){const positions=new Map(Array.from(n.querySelectorAll("button"),item=>[item,item.offsetTop]));
      n.insertBefore(from,from.offsetTop<b.offsetTop?b.nextSibling:b);track(n,nav[page]);
      positions.forEach((y,item)=>animate(item,[{transform:"translateY("+(y-item.offsetTop)+"px)"},{transform:"none"}]))}};
    n.append(b);
  }
  $("#utilities").append(link("設定","gear",settings),link("外観切替","sun",()=>persist({外観:body.classList.contains("dark")?"light":"dark"})),
    link("使い方・CLI","circle-question",()=>modal("使い方・CLI",stack(title("DIVE  "+init.version),muted("Development, Inspection & Versioning Environment"),viewer(init.help.join("\n"))))),
    el("div","version","v"+init.version));
  const bar=$("#actions");
  bar.append(ib("chevron-left","戻る",()=>{if(back.length){forward.push(page);openPage(back.pop(),false)}}),
    ib("chevron-right","進む",()=>{if(forward.length){back.push(page);openPage(forward.pop(),false)}}),
    ib("arrows-rotate","更新を確認",async()=>{const v=await call("update");toast(v?"再起動すると v"+v+" に更新されます。":"新しい版はありません。")}),
    ib("minus","最小化",()=>post("min")),ib("window-maximize","最大化・元に戻す",()=>post("max")),
    ib("xmark","閉じて通知領域に格納",()=>post("hide")));
  bar.lastChild.classList.add("close");
  for(const node of [$("header"),$(".brand")]){
    node.onmousedown=e=>{if(!e.button&&!e.target.closest("button"))post("drag")};
    node.ondblclick=e=>{if(!e.target.closest("button"))post("max")};
  }
  $(".version").append(btn("終了",()=>post("exit"),"ghost"));
  theme();openPage(init.start.page||"extract");
  if(init.start.paths||init.start.load)replay[page]?.(init.start);
  requestAnimationFrame(()=>anchor("ready"));
  if(prefs.自動更新確認)call("update").then(v=>{if(v)toast("新しい版 v"+v+" を利用できます。")}).catch(fail)
}
