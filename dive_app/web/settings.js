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

function settings(){
  const fields={},rail=el("div","rail"),navList=el("div","hubNav",el("i","track")),sheet=el("div","sheet"),heading=title("基本");
  const dialog=el("dialog","hub"),box=el("div","hubBody");
  const categories=[["基本","gear"],["外観と演出","sun"],["抽出と比較","clone"],["出力","file-lines"],["履歴","arrows-rotate"],
    ["SQL接続","database"],["個人設定の引き継ぎ","copy"],["DIVEについて","dive"]];
  categories.push(["開発","file-code"]);
  const pages=categories.map(()=>el("div","settingsPage")),menu=[];
  let selected=-1,connections,edited=false,startWas,closing=false;
  function close(){
    if(closing)return;closing=true;
    if(!motion())return dialog.close();
    dialog.classList.add("leaving");
    setTimeout(()=>dialog.close(),190)
  }
  function choose(i){
    const prev=selected;selected=i;heading.textContent=categories[i][0];sheet.replaceChildren(pages[i]);sheet.scrollTop=0;
    track(navList,menu[i]);
    menu[i].focus({preventScroll:true});
    animate(pages[i],[{opacity:0,transform:"translateY("+(prev<i?9:-9)+"px)"},{opacity:1,transform:"none"}]);
    reset.hidden=i>5;
    if(i===5&&!connections)connectionEditor().catch(fail)
  }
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
  const general=group(0,"起動と更新");
  const startup=check("").box;startup.disabled=true;
  call("startup").then(v=>{startWas=v;startup.checked=v;startup.disabled=false}).catch(fail);
  option(general,"circle-right","Windows と一緒に起動","サインインしたときに DIVE を開きます。",startup,"green");
  option(general,"arrows-rotate","更新を自動で確認","起動時に配布先の最新バージョンを調べます。",field("自動更新確認"),"violet");
  const save=group(0,"保存先");
  const dir=field("保存先");dir.placeholder="保存先フォルダ";dir.className="fill";
  save.append(row(dir,btn("参照…",async()=>dir.value=await call("pick",{mode:"folder"})||dir.value)));
  const ui=group(0,"ウィンドウ");
  option(ui,"thumbtack","サイドバーを固定","オフにするとポインターを離したときに折りたたみます。",field("サイドバー固定"),"gold");
  const themes=group(1,"テーマ"),selector=el("div","themes");themes.append(selector);
  const themeInput=field("外観");
  for(const [v,name] of Object.entries({auto:"自動",light:"ライト",dark:"ダーク",xp:"Windows XP",win7:"Windows 7"})){
    const swatch=el("span","swatch "+v,el("i"),el("i"),el("i"));
    const b=btn(swatch,()=>{themeInput.value=v;selector.querySelectorAll("button").forEach(x=>x.classList.toggle("active",x===b))},"themeBtn");
    b.append(name);b.classList.toggle("active",v===prefs.外観);selector.append(b)
  }
  const accent=field("アクセントカラー");accent.type="color";
  option(themes,"circle-dot","アクセントカラー","ライト・ダークで選択や実行に使う色です。",accent);
  const effects=group(1,"演出");
  option(effects,"circle-right","アニメーション","起動、画面切り替え、選択時に動きを付けます。",field("アニメーション"),"violet");
  option(effects,"window-restore","起動アニメーション","現在のテーマでプレビューします。",btn("再生",()=>{close();setTimeout(()=>anchor("replay"),230)}));
  option(effects,"window-restore","GPU 描画","通常はオフでメモリを節約します。動きが重い場合はオンにして再起動してください。",field("GPU描画"));
  const weather=fields.季節テーマ=select(["オフ","雪"]);weather.selectedIndex=Number(prefs.季節テーマ==="snow");
  option(effects,"sun","季節の演出","背景に雪を降らせます。",weather,"gold");
  const fonts=group(1,"フォント");
  for(const key of ["画面フォント","画面サイズ","コードフォント","コードサイズ"])option(fonts,"file-code",key,"",field(key));
  const compare=group(2,"ファイルの読み取り");
  option(compare,"file-lines","Excel シートを含む","セルやシートの情報も読み取ります。",field("シートを含む"),"green");
  option(compare,"clone","VBA の保存差分を無視","保存やビルドのたびに変わる項目を比較から除きます。",field("VBA保存差分を無視"));
  const filtered=group(2,"差分だけを表示");
  option(filtered,"file-lines","表データ","シート・JSON・CSV など",field("表の差分のみ"));
  option(filtered,"file-code","コード","VBA・SQL など",field("コードの差分のみ"),"violet");
  const dest=group(3,"出力後の操作");
  option(dest,"window-restore","HTML ファイルを開く","",field("HTMLを開く"));
  option(dest,"file-lines","フォルダを開く","",field("比較フォルダを開く"),"green");
  const patterns=group(3,"ファイル名とフォルダ名");
  for(const key of Object.keys(prefs).filter(k=>k.endsWith("名")))patterns.append(el("label","field",key,field(key)));
  const log=group(4,"最近の操作");
  option(log,"arrows-rotate","実行履歴を保存","パスや検索条件を保存し、後から復元できます。",field("履歴を保存"));
  option(log,"sun","保存日数","最大 365 日",field("履歴日数"),"gold");
  option(log,"file-lines","保存件数","画面ごとに最大 200 件",field("履歴件数"),"green");
  log.append(row(btn("実行ログ",()=>modal("実行ログ",stack(viewer(sessionLog.join("\n")),btn("ログを消去",()=>{sessionLog.length=0;toast("消去しました")})))),
    btn("履歴を一括消去",async()=>{
      if(await confirmAction("消去","全画面の実行履歴を消去しますか？")){
        for(const page of Object.keys(names))await call("history",{page,record:[]});toast("履歴を消去しました")
      }
    })));
  log.append(btn("ログを書き出す",()=>saveDialog("ログ出力",d=>call("saveLog",{...d,text:sessionLog.join("\n")}),false)));
  const transfer=group(6,"個人設定"),withHistory=check("引き継ぎに履歴を含める（ファイルパスや検索語を含みます）");
  transfer.append(withHistory);
  option(transfer,"arrow-up","エクスポート","SQL 接続設定を含みます。VBA 候補は含みません。",btn("書き出す",async()=>{
    const output=await call("pick",{mode:"folder"});if(output)toast(String(await call("settingsExport",{output,history:withHistory.box.checked})))
  }));
  option(transfer,"arrow-down","インポート","設定ファイルを読み込み、保存済みの設定に反映します。",btn("読み込む",async()=>{
    const path=await call("pick",{mode:"file"});
    if(path&&await confirmAction("読み込む","現在の設定を更新します。\n"+path)){
      prefs=await call("settingsImport",{path,history:withHistory.box.checked});theme();close();toast("個人設定を読み込みました。接続先の変更は再起動後に反映されます。")
    }
  }),"green");
  const about=group(7,"DIVE  "+init.version);
  about.append(title("Development, Inspection & Versioning Environment"),muted("Windows Forms  ·  Microsoft Edge WebView2  ·  Python"));
  option(about,"arrows-rotate","バージョン情報","現在のバージョン  "+init.version,btn("更新を確認",checkUpdate));
  const develop=group(8,"開発");
  option(develop,"window-restore","起動アニメーション","設定を保存せずに再生します。",btn("再生",()=>{close();setTimeout(()=>anchor("replay"),230)}));
  let clicks=0;
  const aboutLogo=btn(icon("dive"),async()=>{
    if(++clicks<(prefs.開発モード?5:10))return;
    clicks=0;await persist({開発モード:!prefs.開発モード});menu[8].hidden=!prefs.開発モード;
    animate(aboutLogo,[{transform:"rotateY(0)"},{transform:"rotateY(360deg)"}],420)
  },"ghost");
  aboutLogo.setAttribute("aria-label","DIVE");about.prepend(aboutLogo);
  async function connectionEditor(defaults=false){
    const data=await call("connections",{defaults});connections=data;
    pages[5].replaceChildren();
    const servers=group(5,"SQL Server"),list=select([]),editor=stack();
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
    const options=group(5,"入力候補");
    for(const [name,key] of [["スキーマ","schemas"],["権限ロール","roles"]]){
      const box=input(name,(data[key]||[]).join("\n"),true);box.oninput=()=>{edited=true;data[key]=box.value.split("\n").filter(Boolean)};
      options.append(name,box)
    }
  }
  const done=primary("保存",async()=>{
    const settings={};for(const [k,x] of Object.entries(fields))settings[k]=x.type==="checkbox"?x.checked:x.type==="number"?Number(x.value):x.value;
    settings.季節テーマ=weather.selectedIndex?"snow":"off";
    if(startWas!==undefined&&startup.checked!==startWas)await call("startup",{enable:startup.checked});
    prefs=await call("settings",{settings,...(edited?{connections}:{})});
    close();theme();toast(edited?"設定を保存しました。接続先の変更は再起動後に反映されます。":"設定を保存しました。")
  });
  categories.forEach(([name,key],i)=>{
    if([2,6,7].includes(i))navList.append(el("hr"));
    const b=btn(icon(key),()=>choose(i),"ghost");
    b.append(name);navList.append(b);menu.push(b)
  });
  menu[8].hidden=!prefs.開発モード;
  const logo=$("#logo").cloneNode(true);logo.removeAttribute("id");
  rail.append(row(logo,title("DIVE 設定")),navList,space(),muted("DIVE  v"+init.version));
  const reset=btn("標準に戻す",async()=>{
    if(!await confirmAction("標準に戻す",categories[selected][0]+" の表示項目を初期値に戻します。保存すると反映されます。"))return;
    for(const [key,x] of Object.entries(fields)){
      if(!pages[selected].contains(x))continue;
      const v=init.defaults[key];
      if(key==="季節テーマ")x.selectedIndex=0;else if(x.type==="checkbox")x.checked=v;else x.value=v
    }
    if(selected===0)startup.checked=false;
    if(selected===1)selector.querySelector("button").click();
    if(selected===5){await connectionEditor(true);edited=true}
  });
  box.append(row(heading,space(),ib("xmark","閉じる",close)),sheet,end(reset,space(),btn("キャンセル",close),done));
  dialog.append(rail,box);body.append(dialog);dialog.oncancel=e=>{e.preventDefault();close()};
  dialog.onclose=()=>{if(dialog.querySelector("#toast"))body.append($("#toast"));dialog.remove()};
  dialog.showModal();choose(0);
  const observer=new ResizeObserver(()=>track(navList,menu[selected]));
  observer.observe(navList);
  dialog.addEventListener("close",()=>observer.disconnect(),{once:true});
}
