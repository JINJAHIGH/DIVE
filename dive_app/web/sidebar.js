// Qt 版と同じ時間・補間式を使い、途中でつかんだときは現在の位置から再開する。
const cubic=t=>t<.5?4*t*t*t:1-4*(1-t)**3;
function tween(ms,paint,ease=t=>t){
  if(!motion()){paint(1);return ()=>{}}
  const start=performance.now();
  let frame;
  function step(now){
    const t=motion()?Math.max(0,Math.min(1,(now-start)/ms)):1;
    paint(ease(t));
    if(t<1)frame=requestAnimationFrame(step)
  }
  frame=requestAnimationFrame(step);
  return ()=>cancelAnimationFrame(frame)
}

let sidebar;
function makeSidebar(){
  const bar=$("#sidebar"),header=bar.querySelector(".brand"),list=bar.querySelector("nav"),tools=$("#utilities");
  const rail=$("#resizeRail"),plate=el("i","track");
  let pinned,expanded,width=226,current=226,top=0,drag,resize,menu,autoClose,tipTimer,tooltip,selected;
  let stopWidth=()=>{},stopSlide=()=>{},stopGear=()=>{};
  list.append(plate);
  function later(){
    clearTimeout(autoClose);
    if(expanded&&!pinned&&!menu&&!drag&&!bar.matches(":hover"))autoClose=setTimeout(()=>setMode(false,false),1000)
  }
  function hideTip(){clearTimeout(tipTimer);tooltip?.remove();tooltip=null}
  function button(name,key,action,beta=false){
    const b=btn(icon(key),action,"nav");
    b.setAttribute("aria-label",name+(beta?"（BETA）":""));
    b.append(el("span","",name));if(beta)b.append(el("small","","BETA"));
    b.onpointerenter=()=>{
      hideTip();
      if(!expanded)tipTimer=setTimeout(()=>{
        if(expanded||drag||!b.matches(":hover"))return;
        const r=b.getBoundingClientRect();tooltip=el("div","railTip",name);
        tooltip.style.left=r.right+"px";tooltip.style.top=r.top+"px";body.append(tooltip)
      },1000)
    };
    b.onpointerleave=hideTip;
    return b
  }
  for(const [key,[name,symbol]] of Object.entries(names)){
    const b=nav[key]=button(name,symbol,()=>openPage(key),["search","git","sql"].includes(key));
    b.dataset.page=key;
    const overlay=icon(symbol);overlay.classList.add("accentIcon");b.append(overlay);
    list.append(b)
  }
  const buttons=Object.values(nav);
  function place(y){
    top=y;plate.style.transform="translateY("+y+"px)";
    for(const b of buttons){
      const dy=y-b.offsetTop;
      b.classList.toggle("overlap",Math.abs(dy)<44);
      b.style.setProperty("--clipTop",Math.max(0,dy-9)+"px");
      b.style.setProperty("--clipBottom",Math.max(0,-dy-8)+"px")
    }
  }
  function selectPage(key){
    const b=nav[key];if(!b)return;
    const y=b.offsetTop;
    stopSlide();
    for(const v of buttons){
      v.classList.toggle("active",v===b);
      v.setAttribute("aria-pressed",v===b);
      v.classList.remove("candidate")
    }
    const start=top;
    if(!selected||start===y)place(y);
    else stopSlide=tween(265,t=>place(Math.round(start+(y-start)*t)),cubic);
    selected=b
  }
  const gear=button("設定","gear",()=>{
    stopGear();
    stopGear=tween(1650,t=>gear.firstChild.style.transform="rotate("+(360*t*t*(3-2*t))+"deg)");
    settings()
  });
  const mode=button("外観モード","sun",()=>persist({外観:body.classList.contains("dark")?"light":"dark"}));
  tools.append(gear,mode,button("使い方・CLI","circle-question",()=>modal("使い方・CLI",
    stack(title("DIVE  "+init.version),muted("Development, Inspection & Versioning Environment"),viewer(init.help.join("\n"))))),
    el("div","version","v"+init.version));
  function swap(dark){
    const key=dark?"moon":"sun",prev=mode.firstChild;
    mode.setAttribute("aria-description",dark?"現在はダークモード":"現在はライトモード");
    if(prev.dataset.icon===key)return;
    const next=icon(key);mode.prepend(next);
    if(!motion()||!selected){prev.remove();return}
    const frames=incoming=>Array.from({length:24},(_,i)=>{
      const p=i/23,a=incoming?p:1-p;
      return {transform:"rotate("+(90*(incoming?p-1:p))+"deg) scale("+(.5+.5*a)+")",opacity:a*a,filter:"blur("+(2*(1-a))+"px)"}
    });
    const opts={duration:300,easing:"cubic-bezier(.23,1,.32,1)"};
    prev.animate(frames(false),opts).onfinish=()=>prev.remove();next.animate(frames(true),opts)
  }
  const toggle=ib("thumbtack","サイドバーを固定する",cycle);
  header.append(toggle);
  function layout(w){
    current=Math.round(w);
    const p=Math.round(40*Math.max(0,Math.min(1,(178-current)/110)))/40;
    body.style.setProperty("--railWidth",current+"px");
    header.style.height=52+40*p+"px";
    toggle.style.left=Math.round(7*p+(current-58)*(1-p))+"px";
    toggle.style.top=Math.round(8+46*p)+"px";
    bar.classList.toggle("compact",current<178);
    bar.classList.toggle("noBeta",current<170);
    bar.style.setProperty("--fade",Math.max(0,Math.min(1,(current-72)/115)))
  }
  function setMode(open,fixed,save=true){
    clearTimeout(autoClose);hideTip();stopWidth();
    const first=pinned===undefined;
    pinned=fixed;expanded=open;rail.hidden=!fixed;
    const label=!open?"サイドバーを展開する":fixed?"固定を解除して折りたたむ":"サイドバーを固定する";
    toggle.title=label;toggle.setAttribute("aria-label",label);
    toggle.replaceChildren(icon(open?"thumbtack":"chevron-right"));draw(toggle.firstChild);
    toggle.classList.toggle("pinned",fixed);
    if(open&&!fixed)toggle.firstChild.style.transform="rotate(32deg)";
    const start=current,end=open?width:68;
    if(first||start===end)layout(end);else stopWidth=tween(220,t=>layout(start+(end-start)*t),cubic);
    if(save&&prefs.サイドバー固定!==fixed){
      prefs.サイドバー固定=fixed;
      call("settings",{settings:{サイドバー固定:fixed}}).catch(async err=>{
        prefs=(await call("init")).settings;setMode(prefs.サイドバー固定,prefs.サイドバー固定,false);fail(err)
      })
    }
    later()
  }
  function cycle(){setMode(!pinned,expanded&&!pinned)}
  bar.onpointerenter=()=>clearTimeout(autoClose);bar.onpointerleave=later;
  bar.ondblclick=e=>{if(!e.target.closest("button"))cycle()};
  function closeMenu(){menu?.remove();menu=null;later()}
  bar.oncontextmenu=e=>{
    e.preventDefault();hideTip();closeMenu();clearTimeout(autoClose);
    menu=el("div","railMenu");
    for(const [name,open,fixed] of [["展開（一時）",true,false],["展開（固定）",true,true],["折りたたむ",false,false]])
      menu.append(btn(name,()=>{closeMenu();setMode(open,fixed)},"ghost"));
    body.append(menu);
    menu.style.left=Math.min(e.clientX,innerWidth-menu.offsetWidth)+"px";
    menu.style.top=Math.min(e.clientY,innerHeight-menu.offsetHeight)+"px";
    menu.firstChild.focus()
  };
  document.addEventListener("pointerdown",e=>{if(menu&&!menu.contains(e.target))closeMenu()},true);
  rail.onpointerdown=e=>{
    if(e.button)return;
    stopWidth();resize={x:e.clientX,width:current};rail.setPointerCapture(e.pointerId)
  };
  rail.onpointermove=e=>{
    if(resize)layout(width=Math.min(360,Math.max(206,Math.round(resize.width+e.clientX-resize.x))))
  };
  rail.onlostpointercapture=()=>resize=null;
  function move(e){
    if(!drag)return;
    if(!drag.moving&&Math.abs(e.clientX-drag.x)+Math.abs(e.clientY-drag.y)<10)return;
    drag.moving=true;list.classList.add("dragging");
    const r=bar.getBoundingClientRect(),y=e.clientY-list.getBoundingClientRect().top,max=buttons.at(-1).offsetTop;
    const inside=e.clientX>=r.left&&e.clientX<r.right&&y>=0&&y<max+44;
    drag.target=inside?buttons.reduce((a,b)=>Math.abs(b.offsetTop+22-y)<Math.abs(a.offsetTop+22-y)?b:a):null;
    list.style.cursor=inside?"grabbing":"not-allowed";
    buttons.forEach(b=>b.classList.toggle("candidate",b===drag.target));
    place(Math.round(Math.max(0,Math.min(max,y-drag.offset))))
  }
  function release(commit){
    if(!drag)return;
    const target=commit&&drag.target,id=drag.id;
    drag=null;list.classList.remove("dragging");list.style.cursor="";
    if(list.hasPointerCapture(id))list.releasePointerCapture(id);
    if(target&&target!==selected){target.focus({preventScroll:true});openPage(target.dataset.page)}
    else selectPage(page);
    later()
  }
  list.onpointerdown=e=>{
    hideTip();if(e.button||drag)return;
    const y=e.clientY-list.getBoundingClientRect().top;
    const onPlate=y>=top&&y<top+44;
    if(!onPlate&&e.target.closest("button")!==selected)return;
    e.preventDefault();stopSlide();clearTimeout(autoClose);
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,offset:y-(onPlate?top:selected.offsetTop)};
    list.setPointerCapture(e.pointerId)
  };
  list.onpointermove=e=>{if(drag&&e.pointerId===drag.id){if(e.buttons&1)move(e);else release(false)}};
  list.onpointerup=e=>{if(drag&&e.pointerId===drag.id){move(e);release(true)}};
  list.onlostpointercapture=list.onpointercancel=()=>release(false);
  window.addEventListener("blur",()=>{release(false);closeMenu()});
  window.addEventListener("keydown",e=>{if(e.key==="Escape"){release(false);closeMenu()}});
  bar.addEventListener("pointerdown",e=>{
    hideTip();
    const b=e.target.closest("button");if(!b||e.button||!motion())return;
    function tap(pressed){
      const from=parseFloat(getComputedStyle(b).scale)||1,to=pressed ? .97 : 1;
      b.getAnimations().filter(a=>a.id==="tap").forEach(a=>a.cancel());
      const w=Math.sqrt(325);
      b.animate(Array.from({length:28},(_,i)=>{
        const t=.45*i/27;
        return {scale:to+(from-to)*Math.exp(-15*t)*(Math.cos(w*t)+15/w*Math.sin(w*t))}
      }),{id:"tap",duration:450,fill:pressed?"forwards":"none"})
    }
    tap(true);
    const end=()=>{tap(false);for(const k of ["pointerup","pointercancel","blur"])window.removeEventListener(k,end)};
    for(const k of ["pointerup","pointercancel","blur"])window.addEventListener(k,end)
  },true);
  return {selectPage,update(dark){
    if(pinned!==prefs.サイドバー固定)setMode(prefs.サイドバー固定,prefs.サイドバー固定,false);
    swap(dark)
  }}
}
