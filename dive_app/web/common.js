// ウィンドウの表示と、現在のページに表示されているタブを一緒に管理する。
let revealing,lastFocus;
const topDialog=()=>Array.from(document.querySelectorAll("dialog[open]")).at(-1);
function requestHide(){
  const dlg=topDialog();
  if(!dlg)return post("hide");
  if(dlg.dispatchEvent(new Event("cancel",{cancelable:true})))dlg.close()
}
document.addEventListener("focusin",e=>{
  if(e.target.matches("input,textarea,select,button,[tabindex],[contenteditable=true]"))lastFocus=new WeakRef(e.target)
});
function windowChanged(state){
  const wasHidden=hostHidden;
  hostHidden=state==="Hidden"||state==="Minimized";
  body.classList.toggle("hostHidden",hostHidden);
  if(hostHidden){revealing?.skipTransition();notices.close();hideHint()}
  else{
    const max=$("#actions .maximize"),large=state==="Maximized";
    body.classList.toggle("maximized",large);
    if(max&&max.dataset.state!==state){
      max.dataset.state=state;max.dataset.hint=large?"元に戻す":"最大化";max.setAttribute("aria-label",max.dataset.hint);
      max.replaceChildren(icon(large?"window-restore":"window-maximize"))
    }
    if(wasHidden)requestAnimationFrame(()=>{
      const node=lastFocus?.deref(),dlg=topDialog();
      if(node?.offsetWidth&&(!dlg||dlg.contains(node)))node.focus({preventScroll:true});
      else if(dlg&&!dlg.contains(document.activeElement))dlg.focus()
    })
  }

  notices.pause();snow.update()
}
const route=(()=>{
  const past=[],future=[];
  let current,restoring=false;
  function snapshot(){
    const tabs=[];
    for(const n of pages[page].querySelectorAll(".tabs")){
      if(n.panels&&!n.closest("[hidden]"))tabs.push({ref:new WeakRef(n),index:n.index})
    }
    return {page,tabs}
  }
  function valid(item){
    return pages[item.page]?.isConnected&&item.tabs.every(({ref,index})=>{
      const n=ref.deref(),b=n?.firstChild.children[index+1];
      return n?.isConnected&&b&&!b.hidden&&!b.disabled
    })
  }
  function available(list){
    while(list.length&&!valid(list.at(-1)))list.pop();
    return list.length>0
  }
  function controls(){
    const buttons=$("#actions").children;
    if(buttons.length){buttons[0].disabled=!available(past);buttons[1].disabled=!available(future)}
  }
  function remember(){
    if(restoring||!page)return;
    const next=snapshot();
    if(current?.page===page&&next.tabs.length===current.tabs.length&&
       next.tabs.every(({ref,index},i)=>current.tabs[i].ref.deref()===ref.deref()&&current.tabs[i].index===index))return;
    if(current)past.push(current);
    current=next;future.length=0;controls();snow.update(true)
  }
  function go(back){
    const src=back?past:future,dest=back?future:past;
    if(active||topDialog()||!available(src))return controls();
    const item=src.pop();
    dest.push(current);restoring=true;
    try{
      openPage(item.page);
      for(const {ref,index} of item.tabs){
        const node=ref.deref();
        if(node?.isConnected&&node.index!==index)node.show(index)
      }
      current=snapshot()
    }finally{restoring=false;controls();snow.update(true)}
  }
  for(const type of ["mousedown","mouseup","auxclick"])window.addEventListener(type,e=>{
    if(e.button!==3&&e.button!==4)return;
    e.preventDefault();
    if(type==="mousedown")go(e.button===3)
  },true);
  return {go,remember,controls}
})();
function heading(){
  if(!page)return;
  const header=$("header"),title=header.querySelector("h1");
  header.classList.toggle("narrow",header.clientWidth<620);
  let label=title.querySelector("span");
  if(title.dataset.page!==page){
    title.dataset.page=page;label=el("span");
    title.replaceChildren(icon(names[page][1]),label);
    if(["sql","search","git"].includes(page))title.append(el("small","","BETA"))
  }
  label.textContent=page==="extract"?"Officeファイル抽出":names[page][0];
  if(title.scrollWidth>title.clientWidth)label.textContent=page==="extract"?"ファイル抽出":names[page][0];
  if(page==="extract"&&title.scrollWidth>title.clientWidth)label.textContent="抽出"
}
function ensurePage(key){
  if(pages[key])return;
  const factory={extract:extractPage,compare:comparePage,git:gitPage,sql:sqlPage,search:searchPage}[key];
  const node=el("section","",factory());
  node.hidden=true;pages[key]=node;$("#pages").append(node)
}
function openPage(key){
  const starting=!page;
  ensurePage(key);
  for(const k in pages)pages[k].hidden=k!==key;
  page=key;sidebar.selectPage(key);heading();route.remember();
  if(starting&&!active)$("#status").textContent=$("#status").dataset.hint="準備完了"
}
function preparePages(){
  const queue=["compare","search","git"];
  function prepare(){
    while(queue.length&&pages[queue[0]])queue.shift();
    if(queue.length&&!active&&!hostHidden&&!document.hidden&&!topDialog())ensurePage(queue.shift());
    if(queue.length)setTimeout(prepare,queue[0]==="git"?900:450)
  }
  setTimeout(prepare,450)
}

function confirmAction(label,text,required,hint){
  return new Promise(resolve=>{
    const dlg=el("dialog","confirm"),field=input(hint==="実行先のサーバー名"?"サーバー名を入力":"表示名を入力"),cancel=btn("キャンセル",()=>finish(false));
    const ok=primary(label,()=>finish(true)),content=stack(title(label),code(text));
    const options=[cancel,ok];
    if(required){
      content.append(muted((hint==="実行先のサーバー名"?hint:"実行先の表示名")+"を入力してください　"+required),field);options.unshift(field);
      ok.disabled=true;field.oninput=()=>ok.disabled=field.value!==required
    }
    if(hint)content.append(el("div","warning",hint));
    content.append(end(cancel,ok));dlg.append(content);
    let closing=false;
    function finish(yes){
      if(closing||yes&&ok.disabled)return;
      closing=true;
      const close=()=>dlg.close(yes?"ok":"");
      if(!motion())return close();
      dlg.classList.add("leaving");setTimeout(close,140)
    }
    dlg.oncancel=e=>{e.preventDefault();finish(false)};
    dlg.onkeydown=e=>{
      if(e.isComposing)return;
      if(e.key==="Enter"){e.preventDefault();e.stopPropagation()}
      if(e.key==="Tab"){
        e.preventDefault();
        const list=options.filter(n=>!n.disabled);
        list[(list.indexOf(document.activeElement)+(e.shiftKey?-1:1)+list.length)%list.length].focus()
      }
    };
    dlg.onpointerdown=e=>{if(e.target===dlg&&!inside(dlg,e))finish(false)};
    dlg.onclose=()=>{
      if(dlg.querySelector("#toast"))body.append($("#toast"));
      dlg.remove();resolve(dlg.returnValue==="ok")
    };
    body.append(dlg);dlg.showModal();options[0].focus()
  })
}
function inside(node,e){
  const r=node.getBoundingClientRect();
  return e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom
}
async function restoreSettings(){
  const {warning,path}=await call("settingsWarning");
  if(!warning)return true;
  const answer=await new Promise(resolve=>{
    const dlg=modal("設定を復旧",stack(code(warning),muted(path)),[
      btn("後で",()=>dlg.close()),btn("元ファイルを退避",()=>dlg.close("move")),
      primary("退避して既定値で再作成",()=>dlg.close("new"))
    ]);
    dlg.addEventListener("close",()=>resolve(dlg.returnValue))
  });
  if(!answer)return false;
  const {backup,...settings}=await call("recover",{recreate:answer==="new",includeBackup:true});
  prefs=settings;theme();
  toast((answer==="new"?"設定を再作成しました。":"設定ファイルを退避しました。")+(backup?"\n"+backup:""));return true
}
let openingSettings=false;
async function openSettings(log=false){
  if(openingSettings)return;
  if(topDialog()?.openLog&&log===true)return topDialog().openLog();
  if(active||topDialog()){if(log===true)await openLogWindow();return}
  openingSettings=true;
  try{
    if(log!==true&&!await restoreSettings())return;
    if(active||topDialog())return;
    const background=await call("settingsBackground").catch(()=>null);
    if(!active&&!topDialog()&&!hostHidden)settings(log,background)
  }
  finally{openingSettings=false}
}
async function openHelp(){
  const tabsRoot=tabs("使い方","コマンドライン"),[guide,cli]=tabsRoot.panels;
  const dlg=modal("使い方・CLI",tabsRoot,[primary("閉じる",()=>dlg.close())]);
  dlg.classList.add("guide");guide.classList.add("guideBody");
  for(const [label,example] of [
    ["抽出",'.\\DIVE.exe extract "C:\\Work\\売上.xlsm" -o "C:\\Work\\結果"'],
    ["抽出情報を取得",'.\\DIVE.exe inspect "C:\\Work\\売上.xlsm" --tsv "C:\\Work\\情報.tsv"'],
    ["比較してHTMLに保存",'.\\DIVE.exe compare "旧.xlsm" "新.xlsm" --html "比較.html"'],
    ["比較ページを起動",'.\\DIVE.exe gui --page compare "旧.xlsm" "新.xlsm"']
  ]){
    const box=input(label,example);box.readOnly=true;
    cli.append(title(label),row(box,ib("copy","コマンドをコピー",()=>call("clipboard",{text:box.value}))))
  }
  cli.append(muted("引数の一覧は DIVE.exe --help、各コマンドの引数は DIVE.exe compare --help のように確認できます。"));
  // 同梱のガイドだけを挿入する。外部やファイルには遷移しない。
  guide.innerHTML='<a name="top"></a>'+await call("guide");
  guide.onclick=e=>{
    const link=e.target.closest("a[href]");if(!link)return;
    e.preventDefault();const name=link.getAttribute("href").slice(1);
    guide.querySelector('[name="'+CSS.escape(name)+'"]')?.scrollIntoView()
  }
}

const notices=(()=>{
  const host=$("#toast"),records=[],cards=[],expanded=new Set();
  const types={INFO:["完了","circle-check"],WARNING:["要確認","circle-exclamation"],ERROR:["エラー","circle-exclamation"],UPDATE:["アップデート","arrow-up"]};
  let panel;
  function detail(record,full=false){
    const {msg,level}=record,[label,key]=types[level];
    const brief=msg.trim().replace(/\s+/g," ");
    const text=el("div","noticeBody",full?msg:brief.length>155?brief.slice(0,154)+"…":brief);
    text.dataset.hint=msg;
    text.onclick=async e=>{
      if(e.ctrlKey){
        const path=await call("pathLocation",{text:msg});
        if(path)await call("folder",{path})
      }else if(text.textContent!==msg)text.textContent=msg
    };
    const header=row(icon(key),el("strong","",label),space());
    if(full)header.append(muted(record.time));
    const node=el("div","note "+level,header,text);
    return node
  }
  function close(){panel?.remove();panel=null}
  function render(){
    if(!panel)return;
    const offsets=new Map(Array.from(panel.querySelectorAll("[data-group]"),n=>[n.dataset.group,n.getBoundingClientRect().top]));
    const clear=btn("すべてクリア",()=>{
      records.length=0;expanded.clear();cards.slice().forEach(c=>c.remove());render()
    });
    clear.disabled=!records.length;
    const list=el("div","stack noticeList");
    panel.replaceChildren(row(title("通知"),space(),clear,ib("xmark","通知履歴を閉じる",close)),list);
    if(!records.length)list.append(muted("通知はありません。"));
    const groups=new Map();
    for(const r of records){
      if(!groups.has(r.group))groups.set(r.group,[]);
      groups.get(r.group).push(r)
    }
    for(const [name,items] of groups){
      const open=expanded.has(name);
      const keys={"ファイル抽出":"file-lines","比較":"clone","検索":"magnifying-glass","SQL":"database","Git":"code-branch","設定":"gear"};
      const group=stack(row(icon(keys[name]||"bell"),title(name),space(),muted(String(items.length))),detail(items[0],true));
      group.dataset.group=name;
      if(open)for(const item of items.slice(1))group.append(detail(item,true));
      if(items.length>1)group.append(btn(open?"折りたたむ":"＋"+(items.length-1)+"件の通知",()=>{
        if(open)expanded.delete(name);else expanded.add(name);render()
      },"ghost"));
      list.append(group)
    }
    for(const n of list.children){
      const y=offsets.get(n.dataset.group);
      if(y)animate(n,[{translate:"0 "+(y-n.getBoundingClientRect().top)+"px"},{translate:"0 0"}],210)
    }
  }
  function toggle(){
    if(panel)return close();
    panel=el("div","noticePanel stack");body.append(panel);render();
    animate(panel,[{opacity:0,translate:"0 -8px"},{opacity:1,translate:"none"}],210)
  }
  document.addEventListener("pointerdown",e=>{if(panel&&!panel.contains(e.target)&&!e.target.closest(".bell"))close()},true);
  window.addEventListener("keydown",e=>{if(e.key==="Escape")close()});
  function pause(){for(const c of cards)c.pause()}
  document.addEventListener("visibilitychange",pause);
  function removeUpdate(){
    for(const card of cards.slice())if(card.level==="UPDATE")card.remove()
  }
  function show(msg,level,group,actions,duration){
    const time=new Date().toLocaleString("ja-JP",{month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false});
    const record={msg,level:types[level]?level:"INFO",group:group==="抽出"?"ファイル抽出":group,time};
    records.unshift(record);if(records.length>100)records.pop();render();
    if(level==="UPDATE")removeUpdate();
    if(cards.length>=3)(cards.find(c=>c.level!=="ERROR")||cards[0]).remove(true);
    const node=detail(record),frames=[{opacity:0,translate:"0 16px"},{opacity:1,translate:"0 0"}];
    let timer,remaining=duration??(level==="WARNING"?6500:level==="INFO"?4500:0);
    function remove(immediate=false){
      if(!cards.includes(item))return;
      clearTimeout(timer);cards.splice(cards.indexOf(item),1);
      if(!motion()||immediate)node.remove();
      else node.animate(frames,{direction:"reverse",duration:215,easing:"ease-in"}).finished.finally(()=>node.remove())
    }
    function schedule(){
      if(!remaining||!cards.includes(item))return;
      if(timer){clearTimeout(timer);timer=null}
      if(!hostHidden&&!document.hidden&&!node.matches(":hover")){
        timer=setTimeout(()=>remove(),remaining)
      }
    }
    const item={level,remove,pause:schedule};cards.push(item);
    node.firstChild.append(ib("xmark","通知を閉じる",()=>remove()));
    if(["ERROR","WARNING"].includes(level))actions=[["ログを開く",()=>openSettings(true)],...actions];
    if(actions.length)node.append(end(...actions.map(([label,action])=>btn(label,async()=>{
      await action();remove()
    }))));
    for(const event of ["mouseenter","mouseleave"])node.addEventListener(event,schedule);
    const parent=topDialog()||body;if(host.parentNode!==parent)parent.append(host);
    host.append(node);animate(node,frames,215);schedule();return {remove}
  }
  return {toggle,show,close,pause,removeUpdate}
})();

function installUpdates(){
  let notified,checking=false,interrupted=false,interval,retry;
  function schedule(){
    clearTimeout(retry);
    if(prefs.自動更新確認)retry=setTimeout(poll,30000)
  }
  function disable(){
    if(prefs.自動更新確認){
      interval??=setInterval(poll,3600000);
      return
    }
    clearInterval(interval);interval=null;clearTimeout(retry);
    notified=null;notices.removeUpdate();
    if(checking&&!manualUpdate){interrupted=true;post("stopUpdate")}
  }
  async function poll(){
    if(!prefs.自動更新確認)return disable();
    if(checking||hubUpdate)return;
    clearTimeout(retry);
    if(active||pendingGit||requests.size)return schedule();
    checking=true;interrupted=false;
    try{
      const revision=manualRevision,version=await checkUpdate(false);
      if(revision!==manualRevision||!version||version===notified||!prefs.自動更新確認||interrupted||active)return;
      notified=version;
      toast("新しい版 v"+version+" を利用できます。","UPDATE",[
        ["再起動",()=>active?toast("処理が終わってから再起動してください。"):post("restart")],["無視",()=>{notified=null}],
        ["今後表示しない",()=>persist({自動更新確認:false})]
      ])
    }catch(err){
      if(!active&&!interrupted&&!err.cancelled)logLine(err.message,"WARNING","アプリ");
      if(err.cancelled&&!interrupted&&prefs.自動更新確認)schedule()
    }
    finally{checking=false}
  }
  window.addEventListener("preferences",disable);disable();poll()
}
const copyTimers=new WeakMap();
function copied(source){
  if(!source.isConnected||!source.matches("button"))return;
  const svg=source.querySelector("svg");
  if(!svg)return;
  const original=svg.dataset.copySource||svg.dataset.icon;
  svg.dataset.copySource=original;clearTimeout(copyTimers.get(svg));
  function paint(key){
    svg.dataset.icon=key;draw(svg);
    animate(svg,[{opacity:0,scale:".55"},{opacity:1,scale:"1"}],150)
  }
  paint("check");
  copyTimers.set(svg,setTimeout(()=>{paint(original);delete svg.dataset.copySource},2300))
}
// 文字列または区切り付きの項目を表示。追従は部品ごとに指定できる。
function setHint(node,content,{follow=false}={}){
  node.removeAttribute("title");
  node.hintParts=Array.isArray(content)?content:null;
  node.dataset.hint=node.hintParts?content.join(" ｜ "):content;
  node.hintFollow=follow
}
ReportUI.setHint=setHint;
let hintBox,hintSource,follower;
function helpTip(text){
  const b=ib("circle-question",text,()=>showHint(b));b.classList.add("helpTip");return b
}
function withHelp(control,text){
  return el("div","withHelp",control,helpTip(text))
}
function followPointer(box){
  let frame=0,last=0,x,y,vx=0,vy=0,tx,ty,width,height;
  function paint(){box.style.translate=x+"px "+y+"px"}
  function tick(now){
    frame=0;
    if(!box.isConnected)return;
    // CursorFollow のばね (k=500, c=50) を小刻みに積分する。
    let dt=Math.min(.064,Math.max(0,now-last)/1000);
    last=now;
    while(dt>0){
      const step=Math.min(dt,1/240);
      vx+=(500*(tx-x)-50*vx)*step;vy+=(500*(ty-y)-50*vy)*step;
      x+=vx*step;y+=vy*step;dt-=step
    }
    if(Math.hypot(tx-x,ty-y)<.1&&Math.hypot(vx,vy)<2){
      x=tx;y=ty;vx=vy=0
    }else frame=requestAnimationFrame(tick);
    paint()
  }
  function move(e){
    const above=e.clientY+height+25>innerHeight;
    const maxX=innerWidth-width-6,maxY=innerHeight-height-6;
    tx=Math.max(6,Math.min(e.clientX+12,maxX));
    ty=Math.max(6,Math.min(above?e.clientY-height-10:e.clientY+19,maxY));
    box.style.transformOrigin=(e.clientX>tx+width/2?"right ":"left ")+(above?"bottom":"top");
    if(x==null||!motion()){x=tx;y=ty;vx=vy=0;paint();return}
    if(!frame){last=performance.now();frame=requestAnimationFrame(tick)}
  }
  function update(event){
    width=box.offsetWidth;height=box.offsetHeight;
    if(x!=null){x=Math.min(x,innerWidth-width-6);y=Math.min(y,innerHeight-height-6);paint()}
    move(event)
  }
  function remove(){
    cancelAnimationFrame(frame);
    document.removeEventListener("pointermove",move);
    box.remove();follower=null
  }
  function leave(){
    cancelAnimationFrame(frame);
    document.removeEventListener("pointermove",move);
    const style=getComputedStyle(box);
    const exit=box.animate([{scale:style.scale,opacity:style.opacity},{scale:0,opacity:0}],
      {duration:200,easing:"cubic-bezier(.4,0,.2,1)",fill:"forwards"});
    exit.onfinish=()=>{if(box.isConnected)remove()}
  }
  document.addEventListener("pointermove",move);
  if(motion()){
    const w=Math.sqrt(550-15*15);
    box.animate(Array.from({length:31},(_,i)=>{
      const t=i/100;
      return {scale:i===30?1:1-Math.exp(-15*t)*(Math.cos(w*t)+15/w*Math.sin(w*t)),opacity:i/30}
    }),{duration:300,id:"hintIn"})
  }
  return {update,leave,remove}
}
function hideHint(){
  if(follower)follower.remove();
  else hintBox?.remove();
  hintBox=hintSource=null
}
function hintOwner(node){
  return node?.closest?.("select[data-hint]")||node
}
function showHint(source,event){
  if(source&&document.querySelector(".sqlCopyMenu:popover-open"))return;
  if(!source&&!hintSource)return;
  if(!source||source.closest("#sidebar nav"))return hideHint();
  const owner=hintOwner(source),option=source.selectedOptions?.[0];
  const content=option?.hintParts?option:source;
  const text=content.dataset.hint;
  if(!text)return hideHint();
  const setting=owner.hintFollow;
  const follow=event&&event.pointerType!=="touch"&&(typeof setting==="function"?setting():setting);
  // 下の選択肢へ移るときも同じ吹き出しと速度を維持する。
  const reuse=follow&&follower&&hintSource&&hintOwner(hintSource)===owner;
  if(hintSource===source&&hintBox?.isConnected)return;
  if(!reuse){
    hideHint();
    hintBox=el("div","hintBox");
    hintBox.setAttribute("role","tooltip");
    (topDialog()||body).append(hintBox);
    if((follow||source.matches("option"))&&hintBox.showPopover){
      hintBox.popover="manual";hintBox.showPopover()
    }
  }
  hintSource=source;
  hintBox.classList.toggle("hintParts",!!content.hintParts);
  if(content.hintParts)hintBox.replaceChildren(...content.hintParts.map(part=>el("span","",part)));
  else hintBox.textContent=text;
  if(follow){
    hintBox.classList.add("followingHint");
    follower??=followPointer(hintBox);follower.update(event);return
  }
  const r=source.getBoundingClientRect(),h=hintBox.offsetHeight;
  hintBox.style.left=Math.max(4,Math.min(event?.clientX??r.left,innerWidth-hintBox.offsetWidth-6))+"px";
  const y=event?.clientY??r.bottom;
  hintBox.style.top=(y+h+21>innerHeight?Math.max(4,(event?.clientY??r.top)-h-5):y+(event?16:5))+"px"
}
document.addEventListener("pointerover",e=>showHint(e.target.closest("[data-hint]"),e));
document.addEventListener("pointerout",e=>{
  if(!hintSource||hintSource.contains(e.relatedTarget))return;
  if(follower&&motion()){
    if(hintOwner(e.relatedTarget)===hintOwner(hintSource))return;
    follower.leave();hintSource=hintBox=null
  }else hideHint()
});
window.addEventListener("blur",hideHint);
window.addEventListener("resize",hideHint);
document.addEventListener("focusout",hideHint);
document.addEventListener("focusin",e=>{if(e.target.matches(".helpTip:focus-visible"))showHint(e.target)});
document.addEventListener("scroll",hideHint,true);
document.addEventListener("compositionstart",e=>{
  const n=e.target;if(!n.placeholder)return;n.dataset.example=n.placeholder;n.placeholder=""
});
document.addEventListener("compositionend",e=>{
  const n=e.target;if(n.dataset.example){n.placeholder=n.dataset.example;delete n.dataset.example}
});
function press(e){
  hideHint();
  const b=e.target.closest("button");
  if(!b||b.disabled||b.closest(".hubNav")||!motion()||e.button||e.repeat)return;
  function tap(pressed){
    const from=parseFloat(getComputedStyle(b).scale)||1,to=pressed ? .97 : 1;
    b.getAnimations().filter(a=>a.id==="tap").forEach(a=>a.cancel());
    if(!motion())return;
    const w=Math.sqrt(325);
    b.animate(Array.from({length:28},(_,i)=>{
      const t=.45*i/27;
      return {scale:to+(from-to)*Math.exp(-15*t)*(Math.cos(w*t)+15/w*Math.sin(w*t))}
    }),{id:"tap",duration:450,fill:pressed?"forwards":"none"})
  }
  tap(true);
  const events=e.type==="keydown"?["keyup","blur"]:["pointerup","pointercancel","blur"];
  const end=()=>{tap(false);for(const k of events)window.removeEventListener(k,end,true)};
  for(const k of events)window.addEventListener(k,end,true)
}
document.addEventListener("pointerdown",press,true);
document.addEventListener("keydown",e=>{
  if(e.key==="Escape")hideHint();
  if(e.key==="Enter"&&e.target.closest("dialog button"))e.preventDefault();
  if(e.key===" "||e.key==="Enter")press(e)
},true);


function palette(value,dark){
  if(prefs.外観==="xp")return ["#1259bd","#cde3ff","#3671bb","#164da2"];
  if(prefs.外観==="win7")return ["#1667a6","#d8effd","#62a9db","#07518e"];
  if(!/^#[0-9a-f]{6}$/i.test(value)||value.toLowerCase()==="#0065ce")
    return dark?["#4a9dff","#263f61","#42648e","#72b2ff"]:["#0065ce","#e1edff","#afcbed","#0055af"];
  const mix=(a,b,p)=>a.map((x,i)=>Math.round(x+(b[i]-x)*p));
  let rgb=value.slice(1).match(/../g).map(s=>parseInt(s,16));
  const limit=dark?167:105,L=(Math.min(...rgb)+Math.max(...rgb))/2;
  const target=Array(3).fill(dark?255:0),surface=dark?[48,49,54]:[255,255,255];
  if(dark?L<limit:L>limit){
    const ratio=Math.min(limit,255-limit)/(Math.min(L,255-L)||1);
    rgb=rgb.map(x=>Math.round(limit+(x-L)*ratio))
  }
  for(;;){
    const lum=rgb.reduce((v,x,i)=>{
      x/=255;
      return v+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
    },0);
    if(dark?lum>=.45:lum<=.15)break;
    rgb=mix(rgb,target,.06)
  }
  return [rgb,mix(surface,rgb,dark ? .16:.10),mix(surface,rgb,dark ? .41:.32),mix(rgb,target,.14)]
    .map(c=>"#"+c.map(x=>x.toString(16).padStart(2,"0")).join(""))
}
const systemScheme=matchMedia("(prefers-color-scheme:dark)");
systemScheme.addEventListener("change",()=>{if(prefs?.外観==="auto")theme()});
window.addEventListener("resize",()=>revealing?.skipTransition());
function theme(reveal=false){
  const dark=prefs.外観==="dark"||prefs.外観==="auto"&&systemScheme.matches;
  if(!motion()){
    revealing?.skipTransition();
    for(const a of document.getAnimations()){
      if(a.id==="tap")a.cancel();
      else if(Number.isFinite(a.effect?.getComputedTiming().endTime))a.finish()
    }
  }
  for(const name of ["dark","light","auto","xp","win7"])body.classList.toggle(name,name===(dark?"dark":prefs.外観));
  body.classList.toggle("still",!motion());
  const colors=palette(prefs.アクセントカラー,dark);
  ["--a","--hover","--selectionLine","--strong"].forEach((k,i)=>body.style.setProperty(k,colors[i]));
  const rgb=colors[0].slice(1).match(/../g).map(c=>parseInt(c,16));
  body.style.setProperty("--checkInk",Math.max(...rgb)+Math.min(...rgb)>308?"#181c22":"#fff");
  body.style.setProperty("--rv-accent","var(--a)");
  body.style.setProperty("--railAccent","var(--a)");
  body.style.setProperty("--size",prefs.画面サイズ+"pt");body.style.setProperty("--codeSize",prefs.コードサイズ+"pt");
  body.style.fontFamily=prefs.画面フォント||'"BIZ UDPゴシック","Yu Gothic UI","Meiryo UI",sans-serif';
  body.style.setProperty("--code",prefs.コードフォント||'"ＭＳ Ｐゴシック","MS PGothic",Consolas,monospace');
  post("trayTheme",{dark,animations:motion()});sidebar.update(dark,reveal);
  document.querySelectorAll("[data-icon]").forEach(draw);
  snow.update()
}
function anchor(op){
  const r=$("#logo").getBoundingClientRect(),scale=devicePixelRatio;
  post(op,{x:(r.left+r.width/2)*scale,y:(r.top+r.height/2)*scale,size:r.width*scale,color:prefs.アクセントカラー})
}
async function persist(patch,reveal=false){
  const before=prefs;

  prefs=await call("settings",{settings:patch});
  if(motion()&&reveal&&document.startViewTransition&&patch.外観!==undefined){
    revealing?.skipTransition();
    const transition=revealing=document.startViewTransition(()=>theme(true));
    try{
      await transition.ready;
      const origin=$("#utilities button:nth-child(2)").getBoundingClientRect();
      const x=origin.x+origin.width/2,y=origin.y+origin.height/2;
      const radius=Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y));
      document.documentElement.animate(Array.from({length:31},(_,i)=>({
        clipPath:"circle("+radius*(1-(1-i/30)**3)+"px at "+x+"px "+y+"px)"
      })),{duration:480,pseudoElement:"::view-transition-new(root)"});
    }catch(err){if(err.name!=="AbortError")throw err}
    finally{await transition.finished;if(revealing===transition)revealing=null;snow.update()}
  }else theme(reveal);
  window.dispatchEvent(new CustomEvent("preferences",{detail:before}))
}
