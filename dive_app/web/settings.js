function comparisonDetail(rows,index,name,request=call){
  const panel=stack(),notes=stack(),choices=select(["ファイル全体","変更前の行","変更後の行","差分行"]),number=input("行番号","1");
  number.type="number";number.min=1;number.style.maxWidth="80px";number.disabled=true;
  choices.onchange=()=>number.disabled=!choices.selectedIndex;
  const sides=["file","old","new","diff"];
  let entries=[];
  const pin=check("コメントを固定"),hide=check("印を隠す");
  const shelf=stack();
  pin.box.onchange=()=>{if(pin.box.checked)shelf.append(notes);else tabsEl.panels[2].append(notes)};
  hide.box.onchange=()=>grid.notes(hide.box.checked?[]:entries);
  const grid=diffTable(rows,name,pos=>edit(pos));
  function showNotes(data){
    entries=data;grid.notes(hide.box.checked?[]:data);
    notes.replaceChildren(...data.map(({pos,note})=>row(btn(choices.options[sides.indexOf(pos.side)]?.text+" "+pos.line+(pos.end_line?"–"+pos.end_line:""),()=>{tabsEl.show(0);grid.jump(pos)}),muted(note.user_id+"　"+note.created_at),btn(note.text,()=>edit(pos,note.text),"ghost"))))
  }
  async function edit(pos,text=""){
    const existing=entries.find(({pos:p})=>p.line===pos.line&&p.side===pos.side&&p.start_column==pos.start_column&&p.end_line==pos.end_line&&p.end_column==pos.end_column);
    if(existing)text=existing.note.text;
    const field=input("コメントを入力",text,true);field.rows=6;
    field.onkeydown=e=>{if(e.ctrlKey&&e.key==="Enter"&&field.value.trim()){e.preventDefault();save(field.value).catch(fail)}};
    const save=async value=>{
      showNotes(await request("annotate",{index,...pos,text:value}));dlg.close()
    };
    const dlg=modal("コメント",field,[text&&btn("削除",async()=>{if(await confirmAction("削除","このコメントを削除しますか？"))await save("")}),space(),primary("保存",()=>{if(field.value.trim())return save(field.value)})])
  }
  const tabsEl=tabs("差分","左右に並べる","コメント");
  tabsEl.panels[0].append(grid);
  request("annotations",{index}).then(data=>{if(data.length)showNotes(data)});
  tabsEl.panels[1].onshow=async()=>{
    const pairs=await request("parallel",{index});
    const value=(r,i)=>r?el("pre",r[0]==="削除"?"minus":r[0]==="追加"?"plus":"",String(r[i]||"")+"  "+r[3]):"";
    tabsEl.panels[1].replaceChildren(columns(["変更前","変更後"],pairs,([a,b])=>[value(a,1),value(b,2)]))
  };
  tabsEl.panels[2].append(row(choices,number,btn("コメントを追加",()=>edit({side:sides[choices.selectedIndex],line:choices.selectedIndex?+number.value:1}))),notes);
  tabsEl.panels[2].onshow=async()=>showNotes(await request("annotations",{index}));
  const pop=btn("コメントを別窓で表示",()=>call("detach",{title:name+"　コメント",dark:body.classList.contains("dark"),changes:false,
    rows:entries.map(({pos,note})=>["コメント",pos.side==="old"?pos.line:"",pos.side==="new"?pos.line:"",choices.options[sides.indexOf(pos.side)].text+" "+pos.line+"　"+note.user_id+"　"+note.text])}));
  panel.jump=grid.jump;panel.append(tabsEl,row(pin,hide,pop),shelf);return panel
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

function settings(){
  const fields={},rail=el("div","rail"),navList=el("div","hubNav",el("i","track")),sheet=el("div","sheet"),heading=title("基本");
  const dialog=el("dialog","hub"),box=el("div","hubBody");
  const categories=[["基本","gear"],["外観","table-columns"],["SQL","database"],["出力","folder"],
    ["履歴","clock"],["ログ","file-lines"],["DIVE について","dive"],["開発","code"]];
  const pages=categories.map(()=>el("div","settingsPage")),menu=[];
  let selected=-1,connections,edited=false,startWas,closing=false;
  function close(){
    if(closing)return;closing=true;
    if(!motion())return dialog.close();
    dialog.classList.add("leaving");
    setTimeout(()=>dialog.close(),220)
  }
  const highlight=navList.firstChild;
  let drag;
  function align(){
    if(!drag)highlight.style.transform="translateY("+menu[selected].offsetTop+"px)"
  }
  function choose(i){
    if(selected===i)return;
    const initial=selected<0;
    if(initial)highlight.style.transition="none";
    else menu[selected].removeAttribute("aria-current");
    selected=i;menu[i].setAttribute("aria-current","page");
    heading.textContent=categories[i][0];heading.hidden=i===6;
    sheet.replaceChildren(pages[i]);sheet.scrollTop=0;
    align();
    if(initial){highlight.getBoundingClientRect();highlight.style.transition=""}
    else if(motion()&&!dialog.getAnimations().length)pages[i].animate([{opacity:.72},{opacity:1}],{duration:135,easing:"ease-out"});
    menu[i].focus({preventScroll:true});
    reset.hidden=i>4;
    if(i===1)loadFonts().catch(fail);
    if(i===2&&!connections)connectionEditor().catch(fail);
    if(i===5)showLog();
    if(i===6)loadDate()
  }
  navList.onpointerdown=e=>{
    const source=e.target.closest('button[aria-current="page"]');
    if(!source||!e.isPrimary||e.button!==0)return;
    drag={source,id:e.pointerId,y:e.clientY,top:source.offsetTop};
    if(e.isTrusted)source.setPointerCapture(e.pointerId)
  };
  navList.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const dy=e.clientY-drag.y;
    if(Math.abs(dy)<4&&!navList.classList.contains("sliding"))return;
    navList.classList.add("sliding");
    const y=Math.max(0,Math.min(navList.offsetHeight-highlight.offsetHeight,drag.top+dy));
    highlight.style.transform="translateY("+y+"px)";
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
    const line=el("div","option",tile,label,control);
    if(control.type==="checkbox"){control.className="switch";label.onclick=()=>control.click()}
    control.setAttribute("aria-label",text);list.append(line);return line
  }
  function field(key){
    const v=prefs[key],x=input(key,v);fields[key]=x;x.className="";
    if(typeof v==="boolean"){x.type="checkbox";x.checked=v}
    if(typeof v==="number"){x.type="number";x.min=1}
    return x
  }
  let imported=false,changes=Promise.resolve();
  const note=muted(""),instant=["サイドバー固定","外観","季節テーマ","アクセントカラー"];
  function applyNow(keys){
    const patch=Object.fromEntries(keys.map(k=>[k,read(fields[k])]));
    changes=changes.then(()=>persist(patch)).catch(error=>{
      for(const k of keys)write(fields[k],prefs[k]);
      showColor();fail(error)
    })
  }
  function read(x){return x.type==="checkbox"?x.checked:x.type==="number"?Number(x.value):x.value}
  function write(x,v){if(x.type==="checkbox")x.checked=v;else x.value=v}
  function draft(){
    const settings={};
    for(const [key,x] of Object.entries(fields)){
      if(!x.validity.valid){
        choose(pages.findIndex(p=>p.contains(x)));x.focus();x.reportValidity();
        throw Error(key+" の入力値を確認してください。")
      }
      settings[key]=read(x)
    }
    return {settings,imported,...(edited?{connections}:{})}
  }
  const general=group(0,"起動とアップデート"),startup=check("").box;
  startup.disabled=true;
  call("startup").then(v=>{startWas=v;if(!imported)startup.checked=v;startup.disabled=false}).catch(fail);
  option(general,"arrows-rotate","アップデートの自動確認","バックグラウンドで定期的にアップデートを確認します。",field("自動更新確認"));
  option(general,"power-off","PC立ち上げ時に起動","Windowsへのサインイン時にDIVEを起動します。",startup,"green");
  const transfer=group(0,"個人設定の引き継ぎ"),withHistory=check("実行履歴（パス・検索語・SQLの実行条件）");
  transfer.append(row(btn("インポート",async()=>{
    const path=await call("pick",{mode:"file"});if(!path)return;
    await changes;
    const data=await call("settingsImport",{path});
    imported=true;edited=false;connections=null;
    for(const [k,x] of Object.entries(fields))write(x,data.settings[k]);
    if(typeof data.startup==="boolean")startup.checked=data.startup;
    showColor();note.textContent=data.history?"「保存」で履歴を既存の履歴に統合します。":"読み込みました。設定を確認して「保存」を押してください。"
  }),btn("エクスポート",async()=>{
    const data=draft(),output=await call("pick",{mode:"folder"});
    if(output)toast(String(await call("settingsExport",{...data,output,history:withHistory.box.checked,startup:startup.disabled?null:startup.checked})))
  })),muted("インポートした内容は「保存」で反映されます。"));
  group(0,"エクスポートに含める項目").append(withHistory);
  option(group(0,"システム"),"window-restore","GPU 描画","変更は再起動後に反映されます。",field("GPU描画"));

  function toggle(list,key,text,switchStyle=false){
    const x=field(key);
    if(switchStyle)x.className="switch";
    list.append(el("label","preference",x,text))
  }
  const appearance=group(1,"画面と配色");
  toggle(appearance,"サイドバー固定","サイドバーの展開を固定する",true);
  for(const [key,values] of [["外観",init.themes],["季節テーマ",init.seasons]]){
    const x=fields[key]=select([]);
    for(const [v,name] of Object.entries(values))x.add(new Option(name,v));
    x.value=prefs[key];appearance.append(el("label","field",key==="外観"?"テーマ":key,x))
  }
  const accent=field("アクセントカラー"),palette=row(),codeLabel=muted("");
  accent.type="color";accent.setAttribute("aria-label","カスタム");
  function showColor(){
    codeLabel.textContent=accent.value;
    for(const b of palette.querySelectorAll("button"))b.setAttribute("aria-pressed",b.value===accent.value)
  }
  for(const [name,color] of Object.entries({ブルー:"#0065ce",バイオレット:"#7952dc",ピンク:"#d33d91",レッド:"#ce3747",オレンジ:"#e07819",グリーン:"#16824d",ティール:"#00858c"})){
    const b=btn("",()=>{accent.value=color;accent.onchange()},"colorChoice");
    b.style.background=color;b.value=color;b.title=name;b.setAttribute("aria-label",name);palette.append(b)
  }
  palette.append(el("label","customColor","カスタム…",accent),codeLabel);
  appearance.append(el("div","field row","アクセントカラー",palette));showColor();
  toggle(appearance,"アニメーション","アニメーションを有効にする",true);
  for(const k of instant)fields[k].onchange=()=>{showColor();applyNow([k])};
  const fonts=group(1,"フォントとサイズ"),fontList=el("datalist");
  fontList.id="fonts"+(++seq);fonts.append(fontList);
  async function loadFonts(){
    if(!fontList.children.length)for(const name of await call("fonts"))fontList.append(new Option(name,name))
  }
  for(const [key,min,max] of [["画面",9,14],["コード",8,24]]){
    const name=field(key+"フォント"),size=field(key+"サイズ");
    name.placeholder="既定";name.setAttribute("list",fontList.id);name.className="fill";
    Object.assign(size,{min,max,required:true});
    fonts.append(el("div","fontLine row",key,name,size,"pt"))
  }
  const filtered=group(1,"比較時に「差分のみ表示」をオンにする対象");
  toggle(filtered,"表の差分のみ","表データ（シート・JSON・CSV など）");
  toggle(filtered,"コードの差分のみ","コード（VBA・SQL など）");

  const dir=field("保存先");dir.placeholder="保存先フォルダ";dir.className="fill";
  group(3,"既定の出力先フォルダ").append(row(dir,btn("参照…",async()=>dir.value=await call("pick",{mode:"folder"})||dir.value)));
  const patterns=group(3,"既定の出力フォルダ・ファイル名");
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
    const x=field(key);x.placeholder=init.defaults[key];patterns.append(el("label","field",label,x))
  }
  patterns.append(muted("任意の文字に {filename} ファイル名、{stem} 拡張子なし、{ext} 拡張子、{user} ユーザー名、{YYYYMMDD} 日付、{HHmmss} 時刻を組み合わせます。空欄は既定名を使用します。"));
  const dest=group(3,"出力後の動作");
  toggle(dest,"HTMLを開く","HTML出力完了後にファイルを開く");
  toggle(dest,"比較フォルダを開く","全ファイル出力完了後にフォルダを開く");
  const compare=group(3,"Officeファイルの解析");
  toggle(compare,"シートを含む","Excelシートの内容を取得する");
  toggle(compare,"VBA保存差分を無視","ビルド毎に変わるVBA項目を無視する");

  const history=group(4,"履歴の保存");
  toggle(history,"履歴を保存","履歴機能を有効にする",true);
  for(const [key,label,max,unit] of [["履歴日数","保存期間",365,"日"],["履歴件数","ページごとの上限",200,"件"]]){
    const x=field(key);x.max=max;x.required=true;history.append(el("label","preference",label,x,unit))
  }
  group(4,"履歴の管理").append(muted("履歴には入力パス・検索語・SQLの接続名やオブジェクト名が含まれます。保存をオフにしても既存の履歴は残ります。保存期間や件数を減らすと、保存時に上限を超えた履歴が削除されます。"),
    row(btn("すべての履歴を消去",async()=>{
      if(await confirmAction("消去","全画面の実行履歴を消去しますか？")){
        for(const page of Object.keys(names))await call("history",{page,record:[]});toast("消去しました")
      }
    })));
  const all=check("すべて",true),filters=logCategories.map(name=>check(name,true)),logText=el("pre","logText");
  function refreshLog(){
    const enabled=logCategories.filter((_,i)=>filters[i].box.checked);
    logText.textContent=sessionLog.filter(r=>enabled.includes(r.category)).map(r=>r.line).join("\n");
    logText.scrollTop=logText.scrollHeight
  }
  all.box.onchange=()=>{for(const x of filters)x.box.checked=all.box.checked;refreshLog()};
  for(const x of filters)x.box.onchange=()=>{all.box.checked=filters.every(y=>y.box.checked);refreshLog()};
  document.addEventListener("logChanged",refreshLog);
  dialog.addEventListener("close",()=>document.removeEventListener("logChanged",refreshLog),{once:true});
  function showLog(){
    pages[5].replaceChildren(el("div","logFilters row",all,...filters),logText,
      row(btn("TXTに書き出す…",()=>saveDialog("ログ出力",d=>call("saveLog",{...d,text:logText.textContent}),false)),
        btn("ログをクリア",()=>{sessionLog.length=0;refreshLog()}),
        btn("別ウィンドウで表示",()=>call("logWindow",{text:logText.textContent,dark:body.classList.contains("dark")}))));
    refreshLog()
  }

  const about=pages[6],date=el("div"),result=row();
  about.classList.add("about");about.setAttribute("aria-label","DIVEについて");about.setAttribute("role","region");result.hidden=true;result.setAttribute("role","status");
  async function loadDate(){
    date.textContent="リリース日時  確認中…";
    date.textContent="リリース日時  "+await call("releaseDate").catch(()=>"未確認")
  }
  const update=btn("アップデートを確認",async()=>{
    update.disabled=true;result.hidden=false;result.textContent="確認中…";
    try{
      const version=await call("update");
      if(version)result.replaceChildren(icon("arrow-up"),"DIVE "+version+" を利用できます。",primary("再起動",async()=>{
        if(!active&&await confirmAction("再起動","更新して再起動します。未保存の内容は失われます。"))post("restart")
      }));
      else result.replaceChildren(icon("circle-check"),"現在のバージョンは最新です。")
    }catch(error){result.replaceChildren(icon("circle-exclamation"),error.message)}
    finally{update.disabled=false}
  },"checkUpdate");
  let clicks=0;
  const fly=aboutEffects(about);
  const aboutLogo=btn(icon("dive"),async()=>{
    fly(aboutLogo);
    if(++clicks<(prefs.開発モード?5:10))return;
    clicks=0;await changes;await persist({開発モード:!prefs.開発モード});
    menu[7].hidden=!prefs.開発モード;
    dialog.classList.toggle("developer",prefs.開発モード);
    if(motion()&&prefs.開発モード){
      const offsets=[8,18,-11,-7,12,-6,-3,4,2,1,0];
      for(const node of [rail,box])node.animate(offsets.map(x=>({
        transform:"translateX("+x*.35+"px)",filter:"drop-shadow("+x+"px 0 #ff000052) drop-shadow("+(-x)+"px 0 #00ffff52)"
      })),{duration:420,easing:"steps(10)"})
    }
  },"aboutLogo");
  aboutLogo.setAttribute("aria-label","DIVE ロゴ");
  about.append(aboutLogo,el("strong","","DIVE"),el("div","","Development, Inspection & Versioning Environment"),
    muted("バージョン "+init.version),date,update,result);
  pages[7].append(primary("起動アニメーションを再生",()=>{close();setTimeout(()=>anchor("replay"),230)}));
  async function connectionEditor(defaults=false){
    const data=await call("connections",{defaults,imported});connections=data;
    pages[2].replaceChildren();
    const servers=group(2,"SQL Server"),list=select([]),editor=stack();
    list.className="fill";
    const render=index=>{
      list.replaceChildren(...data.servers.map(v=>new Option(v.表示名,v.接続名)));list.selectedIndex=index;
      const server=data.servers[index];editor.replaceChildren();
      for(const [k,label] of Object.entries({表示名:"表示名",server:"アドレス",認証:"認証",ユーザー:"ユーザー",password:"パスワード",色:"ラベル色",production:"本番サーバー",trust_server_certificate:"サーバー証明書を信頼"})){
        const v=server[k],x=k==="認証"?select(["Windows","SQL"],v):input(label,v??"");
        x.className="";
        if(k==="password"){x.type="password";x.placeholder="変更する場合のみ入力";x.autocomplete="new-password"}
        if(k==="色")x.type="color";
        if(typeof v==="boolean"){x.type="checkbox";x.checked=v;x.className="switch"}
        x.oninput=()=>{edited=true;server[k]=x.type==="checkbox"?x.checked:x.value;if(k==="表示名")list.options[index].text=x.value};
        if(k==="認証")x.onchange=()=>render(index);
        const line=el("label","field",label,x);
        line.hidden=["ユーザー","password"].includes(k)&&server.認証==="Windows";editor.append(line)
      }
    };
    list.onchange=()=>render(list.selectedIndex);
    servers.append(row(list,btn("追加",()=>{
      edited=true;data.servers.push({接続名:"UserServer-"+Date.now(),表示名:"新しい接続先",server:"",認証:"Windows",ユーザー:"",色:"#0065ce",production:false,trust_server_certificate:false});render(data.servers.length-1)
    }),btn("削除",async()=>{
      if(data.servers.length<2)throw Error("接続先を1件以上残してください。");
      if(await confirmAction("削除",list.selectedOptions[0].text+" の接続設定を削除しますか？")){edited=true;data.servers.splice(list.selectedIndex,1);render(0)}
    })),editor);render(0);
    const options=group(2,"入力候補");
    for(const [name,key] of [["DB.スキーマ候補","schemas"],["権限ロール候補","roles"]]){
      const box=input(name,(data[key]||[]).join("\n"),true);box.oninput=()=>{edited=true;data[key]=box.value.split("\n").filter(Boolean)};
      options.append(name,box)
    }
  }
  const done=primary("保存",async()=>{
    await changes;
    const data=draft();
    if(startWas!==undefined&&startup.checked!==startWas)await call("startup",{enable:startup.checked});
    try{prefs=await call("settings",data)}
    catch(error){
      const key=Object.keys(fields).find(k=>error.message.startsWith(k+"のタグ"));
      if(key){choose(3);fields[key].focus()}else if(edited)choose(2);
      if(startWas!==undefined&&startup.checked!==startWas)await call("startup",{enable:startWas});
      throw error
    }
    close();theme();toast(edited||imported?"設定を保存しました。接続先の変更は再起動後に反映されます。":"設定を保存しました。")
  });
  categories.forEach(([name,key],i)=>{
    if(i===2||i===5)navList.append(el("hr"));
    const mark=icon(key);mark.dataset.tab="true";draw(mark);
    const b=btn(mark,()=>choose(i),"ghost");
    b.append(name);navList.append(b);menu[i]=b
  });
  menu[7].hidden=!prefs.開発モード;
  dialog.classList.toggle("developer",prefs.開発モード);
  rail.append(row(icon("dive"),title("DIVE")),navList,space());
  const reset=btn("既定値",async()=>{
    if(!await confirmAction("既定値","「"+categories[selected][0]+"」の設定を既定値に戻しますか？"))return;
    for(const [key,x] of Object.entries(fields))if(pages[selected].contains(x))write(x,init.defaults[key]);
    if(selected===0){startup.checked=false;withHistory.box.checked=false}
    if(selected===1){showColor();applyNow(instant)}
    if(selected===2){await connectionEditor(true);edited=true}
  });
  sheet.onkeydown=e=>{
    if(e.key==="Enter"&&!e.isComposing&&e.target.matches('input:not([type=checkbox],[type=color])')){
      e.preventDefault();done.click()
    }
  };
  box.append(row(heading,space(),ib("xmark","閉じる",close)),sheet,end(reset,note,space(),btn("キャンセル",close),done));
  dialog.append(rail,box);body.append(dialog);dialog.oncancel=e=>{e.preventDefault();if(drag)finish({pointerId:drag.id});else close()};
  dialog.onclose=()=>{if(imported)post("discardImport");if(dialog.querySelector("#toast"))body.append($("#toast"));dialog.remove()};
  dialog.onpointerdown=e=>{
    if(e.button||e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()
  };
  dialog.showModal();choose(0);
  const observer=new ResizeObserver(align);
  observer.observe(navList);
  dialog.addEventListener("close",()=>observer.disconnect(),{once:true});
}
