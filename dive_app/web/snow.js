// seasonal.py と同じ粒の運動、着地判定、積雪上限を、操作を遮らない一枚の面に描画する。
const snow=(()=>{
  const tau=Math.PI*2,random=(a,b)=>a+Math.random()*(b-a);
  const cover=".card,.drop,.bar,.list,.scroll,.rv,.diff,.mapped,.history,table,pre,.diffToolbar,.gitToolbar",
    control="button,select,input,textarea,label,progress,h1,h2,h3,.muted,.mono,small,[data-seasonal-block]",
    overlay="#toast,.railMenu,.railTip,.noticePanel,.hintBox,[role=tooltip],[role=menu]";
  let canvas,ctx,controller,resize,watch,frame,timer,previous,elapsed=0,w,h,flakes=[],banks=new Map(),shelves=[],blocks=[];
  function particle(initial=false){
    const size=random(2.2,4.5),crystal=Math.random()<.11;
    return {x:Math.random(),y:initial?Math.random():random(-.08,-.01),crystal,
      r:crystal?random(8,13):size,speed:14+size*7+random(0,9),
      sway:random(3,13),phase:random(0,tau),alpha:random(.7,1)}
  }
  function outline(width,floor){
    const count=Math.min(480,Math.max(25,Math.floor(width/2))),values=new Float32Array(count);
    if(floor){
      const [a,b,c]=[random(0,tau),random(0,tau),random(0,tau)];
      for(let i=0;i<count;i++){
        const u=i/(count-1);
        values[i]=.7+.15*Math.sin(u*9+a)+.08*Math.sin(u*22+b)+.025*Math.sin(u*47+c)
      }
    }else{
      // 半楕円を重ね、部品の端を空けて丸い山を作る。
      function mound(x,r,height){
        for(let i=1;i<count-1;i++){
          const q=(i/(count-1)-x)/r;
          if(Math.abs(q)<1)values[i]=Math.max(values[i],height*Math.sqrt(1-q*q))
        }
      }
      for(let i=0;i<Math.min(6,Math.max(1,Math.floor(width/110)));i++){
        const x=random(.12,.88),r=Math.min(.28,random(25,55)/width),height=random(.6,1);
        mound(x,r,height);mound(x+r*.65,r*.65,height*.7)
      }
    }
    return values
  }
  function bankPath(bank){
    const {values,x,y,width,limit,depth}=bank,path=new Path2D();
    const dx=width/(values.length-1);
    let start=-1;
    for(let i=0;i<values.length;i++){
      if(values[i]>.01&&start<0)start=Math.max(0,i-1);
      if(start<0||values[i]>.01&&i<values.length-1)continue;
      path.moveTo(x+start*dx,y);
      for(let j=start;j<i;j++){
        const left=x+j*dx,top=y-values[j]*limit*depth;
        path.quadraticCurveTo(left,top,left+dx/2,(top+y-values[j+1]*limit*depth)/2)
      }
      path.lineTo(x+i*dx,y-values[i]*limit*depth);path.lineTo(x+i*dx,y);path.closePath();start=-1
    }
    return path
  }
  function layout(){
    w=Math.max(1,innerWidth);h=Math.max(1,innerHeight);
    // 拡大率の高いディスプレイでも描画バッファの面積を抑える。
    const scale=Math.min(devicePixelRatio,Math.sqrt(2400000/(w*h)));
    const width=Math.round(w*scale),height=Math.round(h*scale);
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
    ctx.setTransform(width/w,0,0,height/h,0,0)
    const count=Math.min(100,Math.max(24,Math.floor(w*h/13500)));
    flakes.length=Math.min(count,flakes.length);
    while(flakes.length<count)flakes.push(particle(true));
    const left=Math.ceil($("#sidebar")?.getBoundingClientRect().right||0);
    const floor=Math.floor($("footer")?.getBoundingClientRect().top??h)-2;
    blocks=[{l:0,t:0,r:left,b:h},{l:0,t:floor+1,r:w,b:h}];
    const next=new Map();
    function bank(key,x,y,width,limit){
      if(width<1)return;
      const existing=banks.get(key),values=existing?.values||outline(width,key==="floor");
      next.set(key,{x,y,width,limit,values,depth:existing?.depth??(key==="floor"?1:motion()?0:.4)})
    }
    // カード・表の子孫はまとめて遮蔽。行数に比例した測定や描画を避ける。
    for(const node of document.querySelectorAll(cover+","+control+","+overlay)){
      if(node.closest("[hidden],dialog,#sidebar,footer")||node.parentElement.closest(cover+","+overlay))continue;
      const rect=node.getBoundingClientRect();
      if(!rect.width||!rect.height||rect.top>floor||rect.bottom<=0||rect.right<=left||rect.left>=w)continue;
      let l=Math.floor(rect.left)-1,r=Math.ceil(rect.right)+1,t=Math.floor(rect.top)-1,b=Math.ceil(rect.bottom)+1;
      const panel=node.closest(".tabpanel");
      if(panel){
        const clip=panel.getBoundingClientRect();
        l=Math.max(l,clip.left);r=Math.min(r,clip.right);t=Math.max(t,clip.top);b=Math.min(b,clip.bottom)
      }
      if(l>=r||t>=b)continue;
      blocks.push({l,r,t,b});
      if(next.size<99&&r-l>=32&&t>=7&&t<=rect.top&&node.matches(cover+",button,select,input,textarea")&&!node.matches(overlay)){
        bank(node,l+5,t,r-l-10,9)
      }
    }
    bank("floor",left,floor,w-left,30);
    banks=next;shelves=[...banks.values()].sort((a,b)=>a.y-b.y)
  }
  function advance(dt){
    elapsed+=dt;
    const wind=Math.sin(elapsed*.19)*4.5+Math.sin(elapsed*.53)*2;
    for(let i=0;i<flakes.length;i++){
      const f=flakes[i],last=f.y*h;
      f.x=(1+f.x+(wind+Math.sin(elapsed*.7+f.phase)*f.sway)*dt/w)%1;f.y+=f.speed*dt/h;
      const x=f.x*w,y=f.y*h;
      for(const bank of shelves){
        if(bank.y>y)break;
        if(bank.y<last||x<bank.x||x>bank.x+bank.width)continue;
        const index=Math.round((x-bank.x)/bank.width*(bank.values.length-1));
        if(bank.values[index]<=.03||blocks.some(o=>x>=o.l&&x<o.r&&bank.y-1>=o.t&&bank.y-1<o.b))continue;
        bank.depth=Math.min(1,bank.depth+.22);bank.path=null;
        flakes[i]=particle();break
      }
      if(f.y>1.02)flakes[i]=particle()
    }
    for(const bank of shelves)if(bank.depth<1){
      bank.depth=Math.min(1,bank.depth+dt/4);bank.path=null
    }
  }
  function crystal(f,x,y,dark){
    const r=f.r;
    ctx.save();ctx.translate(x,y);ctx.rotate((f.phase*30+elapsed*8)*Math.PI/180);
    ctx.lineCap="round";ctx.lineWidth=Math.max(1,r*.115);
    ctx.strokeStyle=dark?"#f2f9ff":"#b0d0e9";ctx.beginPath();
    for(let i=0;i<6;i++){
      ctx.moveTo(0,0);ctx.lineTo(r,0);ctx.moveTo(r*.23,0);ctx.lineTo(r*.115,r*.23*Math.sqrt(.75));
      for(const [u,length] of [[.38,.26],[.61,.22],[.81,.13]])for(const side of [-1,1]){
        const a=r*u,dx=r*length/2,dy=r*length*Math.sqrt(.75)*side;
        ctx.moveTo(a,0);ctx.lineTo(a+dx,dy);
        if(r>=10&&u===.38){ctx.moveTo(a+dx*.6,dy*.6);ctx.lineTo(a+dx*.6+r*.1,dy*.6)}
      }
      ctx.rotate(tau/6)
    }
    ctx.stroke();ctx.restore()
  }
  function paint(){
    const dark=body.classList.contains("dark");
    ctx.clearRect(0,0,w,h);
    ctx.fillStyle=dark?"#f8fdff":"#aacce6";
    for(const f of flakes){
      const x=f.x*w,y=f.y*h,alpha=f.alpha*(dark?230:220)/255;
      if(f.crystal){ctx.globalAlpha=alpha;crystal(f,x,y,dark)}
      else for(const [scale,level] of [[1.5,.1],[1.2,.18],[.95,.3],[.7,.65]]){
        ctx.globalAlpha=alpha*level;ctx.beginPath();ctx.arc(x,y,f.r*scale,0,tau);ctx.fill()
      }
    }
    ctx.globalAlpha=1;ctx.lineWidth=.7;
    ctx.strokeStyle=dark?"#a6c8de5f":"#a6c8de73";ctx.fillStyle=dark?"#f2faffe1":"#e7f3fcf0";
    for(const bank of shelves)if(bank.depth>.01){
      if(!bank.path)bank.path=bankPath(bank);
      ctx.fill(bank.path);ctx.stroke(bank.path)
    }
    for(const {l,t,r,b} of blocks)ctx.clearRect(l,t,r-l,b-t)
  }
  function paused(){
    return hostHidden||document.hidden||revealing||!!$("dialog[open]")
  }
  function animate(now){
    frame=0;
    if(paused()||!motion()){update();return}
    if(now-previous>=32){
      advance(Math.min(.08,(now-previous)/1000));previous=now;paint()
    }
    frame=requestAnimationFrame(animate)
  }
  function schedule(){
    if(!timer)timer=setTimeout(()=>{timer=0;update()},25)
  }
  function mount(){
    canvas=el("canvas","seasonalSnow");canvas.setAttribute("aria-hidden","true");
    canvas.style.cssText="position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:3";
    ctx=canvas.getContext("2d");body.append(canvas);
    controller=new AbortController();
    const options={signal:controller.signal,capture:true,passive:true};
    for(const type of ["resize","scroll","animationend","transitionend"])window.addEventListener(type,schedule,options);
    document.addEventListener("visibilitychange",()=>update(),options);
    matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change",schedule,options);
    resize=new ResizeObserver(schedule);
    for(const node of document.querySelectorAll("#sidebar,main,footer"))resize.observe(node);
    watch=new MutationObserver(records=>{
      if(records.some(r=>r.target!==canvas&&(!r.target.closest("dialog")||r.attributeName==="open")))schedule()
    });
    watch.observe(body,{childList:true,subtree:true,attributes:true,attributeFilter:["open","hidden","class"]})
  }
  function update(reset=false){
    if(prefs?.季節テーマ!=="snow"){
      if(!canvas)return;
      controller.abort();resize.disconnect();watch.disconnect();
      cancelAnimationFrame(frame);clearTimeout(timer);frame=timer=0;
      canvas.remove();canvas=ctx=null;flakes=[];shelves=[];banks.clear();blocks=[];elapsed=0;
      return
    }
    if(!canvas)mount();
    if(reset){flakes=[];banks.clear();elapsed=0}
    canvas.hidden=paused();
    if(canvas.hidden||!motion()){cancelAnimationFrame(frame);frame=0}
    if(canvas.hidden)return;
    layout();paint();
    if(!frame&&motion()){previous=performance.now();frame=requestAnimationFrame(animate)}
  }
  return {update}
})();
