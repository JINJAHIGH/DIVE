"use strict";
function gitPage(){
  const repo=input("ローカルリポジトリ"),t=tabs("変更","履歴","ブランチ比較","退避"),[work,history,branches,stash]=t.panels;
  const subject=input("コミットの件名"),message=input("説明（任意）","",true),head=stack(),preview=stack(),side=stack(t);
  const splitView=adjustable(side,preview,.41),group=stack(head,splitView);
  group.classList.add("gitWorkspace","fill");head.classList.add("gitHead");side.classList.add("gitWorkspaceNav");preview.classList.add("gitPreview");
  let currentRepo="",branchKey="",remembered=new Map(),focusPath="",previewToken=0,latest,refreshView,fetchTime=0,loading=false;
  const recent=select(["最近のリポジトリ"]),sync=btn(icon("arrows-rotate"),()=>synchronize(),"gitSync"),clock=muted("");
  const branchHead=stack(),branchSlot=row(),refreshButton=btn("更新",()=>refresh());
  const add=btn("追加",()=>{
    const dlg=modal("リポジトリを追加",stack(
      btn("ローカルリポジトリを開く…",()=>{dlg.close();return browse()}),
      btn("リポジトリをクローン…",()=>{dlg.close();return clone()})))
  });
  const browseBar=adjustable(stack(muted("現在のリポジトリ"),row(repo,recent,add)),
    stack(muted("現在のブランチ"),branchSlot),.596);
  recent.setAttribute("aria-label","最近のリポジトリ");
  branchHead.append(row(muted("リポジトリを開いてください。"),space(),refreshButton));
  head.append(browseBar,branchHead);ctrlEnter(repo,()=>refresh(repo.value.trim()));
  let stored=[],comparedBranch="",moduleWidth=.28;
  function histories(rows){
    stored=rows;
    recent.replaceChildren(new Option("最近のリポジトリ",""),...rows.map(r=>new Option(r.options.paths.split(/[\\/]/).pop(),r.options.paths)));
    for(const opt of recent.options)opt.dataset.hint=opt.value;
    if(rows.length)recent.add(new Option("履歴を管理…","__manage__"));
    recent.value=currentRepo;recent.dataset.hint=currentRepo
  }
  call("history",{page:"git"}).then(histories).catch(fail);
  function request(action,extra={}){return call("git",{action,repo:currentRepo,lazy:true,...extra})}
  function displayClock(){
    const elapsed=Math.floor(Date.now()/1000)-fetchTime;
    clock.textContent=loading?"処理中…":!latest?.remote.length?"リモート未設定":"最終取得："+(!fetchTime?"未取得":elapsed<60?Math.max(0,elapsed)+"秒前":elapsed<3600?Math.floor(elapsed/60)+"分前":Math.floor(elapsed/3600)+"時間前")
  }
  const ticker=setInterval(()=>{if(!group.isConnected)clearInterval(ticker);else if(group.offsetWidth)displayClock()},1000);
  function remoteName(d){return d.remote.includes(d.tracking)?d.tracking:d.remote.includes("origin")?"origin":d.remote[0]}
  function busy(on){
    loading=on;sync.classList.toggle("loading",on);sync.disabled=on||!latest?.remote.length;displayClock();
    side.inert=preview.inert=head.inert=on
  }
  async function synchronize(){
    const d=latest,name=remoteName(d);
    if(!d||!name)return;
    if(d.ahead&&d.behind)throw Error("履歴が分岐しています。「ブランチ比較」または Rebase で取り込んでください。");
    const action=sync.dataset.action;
    return change(action,sync.textContent,{index:d.remote.indexOf(name),name})
  }
  async function change(action,label,extra={},required){
    if(loading||active)return;
    const opening=["refresh","clone"].includes(action),path=opening?extra.repo||repo.value.trim():currentRepo;
    if(!path)throw Error("リポジトリを指定してください。");
    if(!opening&&currentRepo!==repo.value.trim())throw Error("リポジトリの変更一覧を更新してください。");
    if(action!=="refresh"&&!await confirmAction(label,[path,extra.name,extra.value].filter(Boolean).join("\n"),required))return;
    const syncing=["fetch","pull","push"].includes(action);
    busy(true);
    try{
      await run(label,async()=>{
        let d;
        try{d=await request(action,{...extra,repo:path})}
        catch(err){
          if(!opening){
            const updated=await request("refresh");
            if(updated.conflicts.length){work.onshow=null;t.show(0)}render(updated)
          }else if(currentRepo){repo.value=currentRepo;recent.value=currentRepo}
          throw err
        }
        if(extra.reopen||action==="clone"||path!==currentRepo||["commit","selectedCommit","amend"].includes(action))subject.value=message.value="";
        currentRepo=repo.value=path;
        const remote=remoteName(d);
        let fetched=["pull","fetch"].includes(action)?extra.name:"";
        if(remote&&["refresh","switch","branch"].includes(action)){
          try{d=await request("fetch",{index:d.remote.indexOf(remote)});fetched=remote}
          catch(err){toast("Fetch に失敗しました。ローカルの状態を表示します。 "+err.message)}
        }
        if(opening||syncing||fetched){
          histories(await request("remember",{replacePath:extra.replacePath,source:action==="clone"?extra.value:null,
            fetched}))
        }
        const opts=stored.find(r=>r.options.paths===path)?.options;
        fetchTime=Number(opts?.fetchTimes?.[remote]||(opts?.remote===remote?opts.fetched:0));
        if(["merge","rebase","resolve","resolveEdited","restore","cherry-pick","revert","reset","squash"].includes(action)){work.onshow=null;t.show(0)}
        render(d)
      })
    }finally{busy(false)}
  }
  const refresh=(path,replacePath)=>change("refresh","変更一覧の更新",{repo:path,replacePath,reopen:!!path});
  async function browse(replacePath){
    const path=await call("pick",{mode:"folder"});
    if(path)await refresh(path,replacePath)
  }
  function clone(urlText="",replacePath){
    const url=input("URL または共有パス",urlText),dest=input("保存先（新しいフォルダ）");
    let parent=replacePath||stored[0]?.options.paths||"";
    parent=parent.slice(0,Math.max(parent.lastIndexOf("\\"),parent.lastIndexOf("/")));
    let auto="";
    function suggest(){
      let path=url.value.trim();
      if(path.includes("://")){
        try{path=decodeURIComponent(new URL(path).pathname)}catch{path=""}
      }
      let name=path.replace(/[\\/]+$/,"").split(/[\\/:]/).pop().replace(/\.git$/i,"").replace(/[<>:"|?*\x00-\x1f]/g,"_").replace(/[. ]+$/,"");
      if(/^(con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³]) *(?:\.|$)/i.test(name))name="";
      if(!dest.value||dest.value===auto)dest.value=auto=name&&parent?parent+"\\"+name:"";
      validate()
    }
    const choose=btn("親フォルダを選択",async()=>{
      const folder=await call("pick",{mode:"folder"});if(folder){parent=folder;dest.value="";suggest()}
    });
    const ok=primary("クローン",async()=>{dialog.close();await change("clone","クローン",{repo:dest.value,value:url.value,replacePath})});
    let revision=0,timer;
    const info=muted("");
    const validate=()=>{
      ok.disabled=true;
      const ticket=++revision;
      clearTimeout(timer);
      info.textContent="フォルダ名まで入力するか、参照から親フォルダを選んでください。";
      if(!url.value.trim()||!dest.value.trim())return;
      timer=setTimeout(async()=>{
        const hint=await request("cloneTarget",{repo:dest.value});
        if(ticket===revision){info.textContent=hint;ok.disabled=!!hint}
      },150)
    };
    const dialog=modal("リポジトリをクローン",stack(title("クローンするリポジトリ"),url,title("保存先"),row(dest,choose),info),[ok]);
    dialog.addEventListener("close",()=>clearTimeout(timer));
    dest.oninput=validate;url.oninput=suggest;suggest();ctrlEnter(dest,()=>ok.click())
  }
  recent.onchange=async()=>{
    const path=recent.value;if(!path)return;
    try{
      if(path==="__manage__"){
        recent.value=currentRepo;
        const list=stack(),dlg=modal("最近のリポジトリ",list);
        for(const entry of stored){
          const folder=entry.options.paths;
          const item=row(code(folder),space(),btn("履歴から削除",async()=>{
            histories(await request("forget",{repo:folder}));item.remove();
            if(!list.childElementCount)dlg.close()
          }));
          list.append(item)
        }
        return
      }
      if(await request("exists",{repo:path}))return await refresh(path);
      recent.value=currentRepo;
      const old=stored.find(r=>r.options.paths===path)?.options;
      const dlg=modal("ローカルリポジトリが見つかりません",code(path),[
        btn("場所を再設定",()=>{dlg.close();return browse(path)}),btn("新しくクローン",()=>{dlg.close();clone(old?.source,path)}),
        btn("設定を削除",async()=>{histories(await request("forget",{repo:path}));dlg.close()})])
    }catch(e){fail(e)}
  };
  async function lineStage(index,name){
    const lines=await request("lines",{index});
    const picks=lines.map(([id,sign,no,text])=>check(sign+" "+no+"　"+text));
    if(!lines.length)throw Error("ステージできる行がありません。");
    const dlg=modal(name,stack(muted("置換の場合は削除行と追加行の両方を選んでください。"),el("div","scroll stack mono",...picks)),[primary("選択した行をステージ",async()=>{
      const selection=lines.flatMap(([id],i)=>picks[i].box.checked?[id]:[]);
      if(!selection.length)throw Error("行を選択してください。");
      dlg.close();await change("stageLines","行単位のステージ",{index,name:name+"　"+selection.length+"行",selection})
    })])
  }
  function upload(source=""){
    const src=pathCard("取り込み元"),dest=input("保存先の親フォルダ（空欄でリポジトリ直下）");
    src.box.value=source;
    const dlg=modal("ファイル・フォルダの取り込み",stack(src,row(dest,btn("参照…",async()=>dest.value=await call("pick",{mode:"folder"})||dest.value)),
      muted("同名フォルダは取り込み元に合わせて同期します。取り込み元にないファイルは削除対象です。")),[primary("差分を確認",async()=>{
      const {destination,...groups}=await request("uploadPreview",{source:src.box.value,destination:dest.value});
      const lines=Object.entries(groups).flatMap(([k,paths])=>paths.map(p=>k+"　"+(p||destination)));
      if(!lines.length){toast("変更はありません。");return}
      dlg.close();await change("upload","取り込みを実行",{destination,name:[src.box.value,"→ "+destination,...lines].join("\n")})
    })])
  }

  function render(d){
    latest=d;previewToken++;
    const key=currentRepo+"\n"+(d.branch||d.head);
    if(branchKey!==key){remembered.clear();focusPath="";comparedBranch="";branchKey=key}
    const branch=select(d.branches,d.branch),remote=select(d.remote,remoteName(d)),merging=d.merging.length>0,conflict=d.conflicts.length>0;
    const blocked=conflict||merging||!!d.ongoing;
    const action=!d.head||!d.branch||blocked?"fetch":!d.upstream?"push":d.behind?"pull":d.ahead?"push":"fetch";
    sync.dataset.action=action;sync.dataset.sync=blocked||d.ahead&&d.behind?"attention":action!=="fetch"?"pending":"";
    sync.replaceChildren(icon("arrows-rotate"),(action==="push"&&!d.upstream?"Publish Branch":action[0].toUpperCase()+action.slice(1))+" "+(remoteName(d)||""));
    branch.onchange=()=>{
      const name=branch.value,index=branch.selectedIndex;branch.value=d.branch;
      if(name!==d.branch)change("switch","切り替え",{index,name}).catch(fail)
    };
    branch.disabled=blocked;
    const newBranch=btn("新規",()=>{
      const field=input("新しいブランチ名");
      const ok=primary("作成",()=>{dlg.close();return change("branch","ブランチ作成",{value:field.value})});
      const dlg=modal("ブランチを作成して切り替え",field,[ok]);ctrlEnter(field,()=>ok.click())
    });
    newBranch.disabled=blocked||!d.head;
    const more=el("details","gitActions",el("summary","","同期先を指定"),row(remote,...["Fetch","Pull","Push"].map(label=>btn(label,()=>{
      const name=label==="Pull"?d.tracking:remote.value;
      if(!name)throw Error("追跡先がありません。");
      more.closest("dialog")?.close();
      return change(label.toLowerCase(),label,{index:d.remote.indexOf(name),name})
    }))));
    remote.onchange=()=>{
      const opts=stored.find(r=>r.options.paths===currentRepo)?.options;
      fetchTime=Number(opts?.fetchTimes?.[remote.value]||(opts?.remote===remote.value?opts.fetched:0));
      displayClock()
    };
    branchSlot.replaceChildren(icon("code-branch"),branch,newBranch);
    const operations=btn("操作",()=>{
      const menu=modal("操作",stack(btn("タグ",()=>{menu.close();openTags()}),d.remote.length>0&&more))
    });
    branchHead.replaceChildren(row(muted("↑ "+d.ahead+"　↓ "+d.behind),space(),operations,d.remote.length>0&&sync,clock,refreshButton));

    const area=stack(),bar=row(),warn=muted(""),output=primary("HTML出力",report);
    const modules=stack(),pair=adjustable(modules,area,moduleWidth);
    pair.onresizepane=ratio=>moduleWidth=ratio;
    modules.classList.add("gitModuleList");modules.hidden=pair.children[1].hidden=true;pair.style.gridTemplateColumns="minmax(0,1fr)";
    const fileTitle=title("変更ファイルを選択してください");fileTitle.classList.add("gitFilename");
    preview.replaceChildren(row(space(),btn("アップロード",()=>upload()),btn("Explorerで開く",()=>call("folder",{path:currentRepo})),btn("VS Codeで開く",()=>request("code")),output),fileTitle,bar,warn,pair);
    let current,renderModules=false,selectedModule,nextFile=()=>{};
    function hideModules(){
      renderModules=false;modules.hidden=pair.children[1].hidden=true;modules.replaceChildren();pair.style.gridTemplateColumns="minmax(0,1fr)"
    }
    function empty(text){
      previewToken++;current=null;fileTitle.textContent=text;area.replaceChildren();bar.replaceChildren();warn.textContent="";hideModules();update()
    }
    function showFiles(files,statuses,office){
      const show=i=>{
        selectedModule=files[i][0];
        area.replaceChildren(...(office?[title(selectedModule)]:[]),diffTable(files[i][1],selectedModule))
      };
      if(!office||!files.length){
        hideModules();
        if(files.length)show(0);else area.replaceChildren(muted("表示できる差分はありません。"));
        return
      }
      const only=check("差分のみ表示"),list=el("div","gitFileList");
      const fill=()=>{
        list.replaceChildren();
        files.forEach(([name],i)=>{
          if(only.box.checked&&statuses[i]==="同一")return;
          const b=btn(statuses[i]+"　"+name,()=>{
            list.querySelector(".active")?.classList.remove("active");b.classList.add("active");show(i)
          },"ghost");
          b.dataset.changed=statuses[i]!=="同一";list.append(b)
        });
        area.replaceChildren(muted("差分のあるOffice内ファイルはありません。"));
        (list.querySelector("[data-changed=true]")||list.firstChild)?.click()
      };
      modules.replaceChildren(muted("Office内ファイル"),only,list);
      modules.hidden=pair.children[1].hidden=false;
      if(!renderModules){
        pair.style.gridTemplateColumns="minmax(0,"+moduleWidth+"fr) 10px minmax(0,"+(1-moduleWidth)+"fr)";
        if(motion())pair.animate([{gridTemplateColumns:"minmax(0,0fr) 10px minmax(0,1fr)"},{gridTemplateColumns:pair.style.gridTemplateColumns}],{duration:175,easing:"cubic-bezier(.65,0,.35,1)"})
      }
      renderModules=true;only.box.onchange=fill;fill()
    }
    async function view(group,index,name,actions=[]){
      const id=++previewToken;
      current={group,index,name,actions};selectedModule=null;
      fileTitle.textContent=name;warn.textContent="";area.replaceChildren(muted("差分を読み込んでいます…"));
      bar.replaceChildren(...actions,space(),btn("次のファイル",()=>nextFile()));
      update();
      if(index==null){area.replaceChildren(muted("双方で削除されています。"));return}
      try{
        const data=await request("diff",{group,index});
        if(id!==previewToken)return;
        warn.textContent=data.warning;showFiles(data.files,data.statuses,data.office)
      }catch(e){if(id===previewToken){hideModules();area.replaceChildren(muted(e.message))}}
    }
    refreshView=()=>{if(current)view(current.group,current.index,current.name,current.actions)};
    function itemsList(group,items){
      const list=el("div","gitFileList");
      let selected=0;
      items.forEach(([type,name],index)=>{
        const b=btn(type+"　"+name,()=>{
          list.querySelector(".active")?.classList.remove("active");b.classList.add("active");selected=index;
          nextFile=()=>list.children[(selected+1)%items.length].click();return view(group,index,name)
        },"ghost");
        list.append(b)
      });
      if(items.length)list.firstChild.click();else empty("変更がありません。");
      return list
    }
    async function report(){
      let options={group:current?.group,module:selectedModule};
      if(t.index===0&&current?.group!=="conflict"){
        options={group:"selected",combined:[],staged:[],module:selectedModule};
        for(const r of entries){
          if(!r.mark.checked||r.conflict!=null)continue;
          if(r.mark.indeterminate||r.index==null)options.staged.push(r.staged);
          else options.combined.push(r.index)
        }
        if(!options.combined.length&&!options.staged.length)throw Error("コミット対象を選択してください。")
      }
      const name=await request("reportName");
      officeExport("Git差分の出力",params=>request("report",{...options,...params}),{html:true,name,asFile:true})
    }
    const entries=d.rows,changeList=el("div","gitFileList"),query=input("ファイル名・パスで絞り込み");
    const filters=["コミット対象","コミット対象外","新規ファイル","変更ファイル","削除ファイル"].map(s=>check(s));
    const filterBox=stack(query,row(...filters),btn("フィルターを解除",()=>{query.value="";filters.forEach(c=>c.box.checked=false);filter()}));
    filterBox.classList.add("gitFilter");filterBox.hidden=true;
    let filtering=false,filterMotion;
    const toggleFilter=btn("絞り込み",()=>{
      const height=filterBox.offsetHeight;
      filterMotion?.cancel();
      filtering=!filtering;toggleFilter.setAttribute("aria-pressed",filtering);
      filterBox.hidden=false;filter();
      if(!motion()){filterBox.hidden=!filtering;return}
      filterMotion=filterBox.animate([{maxHeight:height+"px"},{maxHeight:(filtering?filterBox.scrollHeight:0)+"px"}],
        {duration:170,easing:"cubic-bezier(.65,0,.35,1)"});
      filterMotion.onfinish=()=>filterBox.hidden=!filtering
    });
    function selected(){
      const work=[],staged=[],names=[];
      for(const item of entries)if(item.mark.checked&&item.conflict==null){
        names.push(item.path);
        if(!item.mark.indeterminate&&item.work!=null)work.push(item.work);
        if(item.staged!=null)staged.push(item.staged)
      }
      return {work,staged,name:names.join("\n")}
    }
    const commit=primary("コミット",()=>change("selectedCommit",merging?"マージを確定":"選択分をコミット",
      {...selected(),value:[subject.value.trim(),message.value.trim()].filter(Boolean).join("\n\n")}));
    function update(){
      const n=entries.filter(r=>r.mark?.checked&&r.conflict==null).length;
      commit.textContent=merging?"マージを確定":n?n+" 件をコミット":"コミット";
      commit.disabled=conflict||!!d.ongoing||(merging?entries.some(r=>r.staged!=null&&!r.mark.checked):!n||!subject.value.trim());
      output.disabled=t.index===0&&current?.group!=="conflict"?!n:!current
    }
    subject.oninput=update;
    subject.onkeydown=message.onkeydown=e=>{if(e.ctrlKey&&e.key==="Enter"){e.preventDefault();commit.click()}};
    function filter(){
      const counts=[0,0,0,0,0],enabled=filters.map(c=>filtering&&c.box.checked);
      const term=filtering?query.value.trim().toLowerCase():"";
      for(const r of entries){
        const chosen=r.mark.checked?0:1,type=["?","A"].includes(r.kind)?2:r.kind==="D"?4:3;
        counts[chosen]++;counts[type]++;
        r.tr.hidden=!r.path.toLowerCase().includes(term)||enabled.some((v,i)=>v&&i<2)&&!enabled[chosen]||enabled.slice(2).some(Boolean)&&!enabled[type]
      }
      filters.forEach((c,i)=>{
        if(!c.querySelector("small"))c.append(el("small"));
        c.lastChild.textContent="("+counts[i]+")";c.dataset.hint=counts[i]+" 件"
      });
      if(!entries.some(r=>r.path===focusPath&&!r.tr.hidden)){
        const first=entries.find(r=>!r.tr.hidden);
        if(first)choose(first);else empty("条件に一致するファイルがありません。")
      }
      update()
    }
    filters.forEach(c=>c.box.onchange=filter);query.oninput=filter;
    function choose(r){
      focusPath=r.path;
      for(const item of entries)item.tr.classList.toggle("active",item===r);
      nextFile=()=>{const visible=entries.filter(x=>!x.tr.hidden);if(visible.length)choose(visible[(visible.indexOf(r)+1)%visible.length])};
      if(r.conflict!=null){
        const index=r.conflict,c=d.conflicts[index];
        const adopt=(name,other)=>btn(name,()=>change("resolve",name,{index,name:r.path,other}));
        const names=d.ongoing==="rebase"?["積み直し先","適用中のコミット"]:["現在","相手"];
        return view("conflict",r.index,r.label,[adopt(names[0]+(c.現在?"を採用":"の削除を採用"),false),
          adopt(names[1]+(c.相手?"を採用":"の削除を採用"),true),btn("編集",()=>request("editConflict",{index})),
          btn("編集内容で解決",()=>change("resolveEdited","競合を解決",{index,name:r.path}))])
      }
      const modes=[r.index!=null&&["全体","combined",r.index],r.staged!=null&&["ステージ済み","staged",r.staged],r.work!=null&&["未ステージ","work",r.work]].filter(Boolean);
      const picker=select(modes.map(x=>x[0])),buttons=[];
      if(modes.length>1)buttons.push(picker);
      if(r.work!=null)buttons.push(btn("行を選んでステージ",()=>lineStage(r.work,r.path)));
      picker.onchange=()=>{const [,group,index]=modes[picker.selectedIndex];return view(group,index,r.label,buttons)};
      return picker.onchange()
    }
    function menu(r){
      const operations=stack(...[[currentRepo.replace(/[\\/]$/,"")+"\\"+r.path.replaceAll("/","\\"),"ファイルのパス"],[r.path,"相対パス"]].map(([text,name])=>
        btn(name+"をコピー",()=>{dlg.close();return call("clipboard",{text})})));
      if(r.kind==="?"){
        const parts=r.path.split("/");
        while(parts.length){
          const path=parts.join("/"),folder=path!==r.path;
          operations.append(btn(path+(folder?"/":"")+" を無視",()=>{dlg.close();return change("ignore","無視ルールを追加",{path,folder,name:path})}));
          parts.pop()
        }
      }
      const dlg=modal("ファイルの操作",operations)
    }
    for(const r of entries){
      const mark=r.mark=check("").box,prior=remembered.get(r.path);
      mark.disabled=r.conflict!=null;mark.checked=!mark.disabled&&prior!==false;
      mark.indeterminate=mark.checked&&r.work!=null&&r.staged!=null&&r.index!=null&&prior!==true;
      mark.setAttribute("aria-label",r.path+" をコミット対象にする");
      mark.dataset.hint=mark.indeterminate?"ステージ済みの内容のみ選択中。クリックで変更全体を選択します。":"";
      mark.onchange=()=>{
        if(mark.dataset.hint){mark.checked=true;mark.dataset.hint=""}
        remembered.set(r.path,mark.checked);filter()
      };
      const b=btn(r.label,()=>choose(r),"ghost fill gitName");b.dataset.hint=r.label;
      const [glyph,state]=({M:["pen-to-square","変更"],U:["circle-exclamation","競合"],A:["square-plus","追加"],D:["square-minus","削除"],
        "?":["circle-question","未追跡"],R:["right-left","名前の変更"],C:["copy","コピー"],T:["file-code","種類の変更"]})[r.kind]||["file-lines",r.kind];
      const badge=el("span","gitKind",icon(glyph));
      badge.dataset.kind=r.kind;badge.dataset.hint=state;badge.setAttribute("aria-label",state);
      r.tr=row(mark,b,badge);r.tr.oncontextmenu=e=>{e.preventDefault();menu(r)};
      b.onkeydown=e=>{
        if(e.key===" "){e.preventDefault();mark.click()}
        if(["ArrowDown","ArrowUp"].includes(e.key)){
          const visible=entries.filter(x=>!x.tr.hidden),next=visible[visible.indexOf(r)+(e.key==="ArrowDown"?1:-1)];
          if(next){e.preventDefault();next.tr.querySelector("button").focus();choose(next)}
        }
      };
      changeList.append(r.tr)
    }
    function bulk(yes){
      for(const r of entries)if(!r.mark.disabled&&!r.tr.hidden){
        r.mark.checked=yes;r.mark.indeterminate=false;r.mark.dataset.hint="";remembered.set(r.path,yes)
      }
      filter()
    }
    const discard=both=>{
      const data=selected();
      if(!both)data.staged=[];
      if(!data.work.length&&!data.staged.length)throw Error("変更ファイルを選択してください。");
      data.name+="\n未追跡の対象ファイルは削除されます。";
      return change("discard",both?"ステージも含めて破棄":"未ステージを破棄",{...data,both},d.branch||"HEAD")
    };
    const controls=el("details","gitActions",el("summary","","選択した変更の操作"),row(
      btn("ステージ",()=>change("stage","ステージ",{selection:selected().work,name:selected().name})),
      btn("解除",()=>change("unstage","解除",{selection:selected().staged,name:selected().name})),
      btn("未ステージを破棄",()=>discard(false)),btn("ステージも含めて破棄",()=>discard(true)),
      btn("直前を修正",()=>change("amend","直前のコミットを修正",{value:[subject.value,message.value].filter(Boolean).join("\n\n"),name:"ステージ済みの変更を含みます。空欄は元のメッセージを維持します。"}))));
    work.replaceChildren(row(btn("全て選択",()=>bulk(true)),btn("全て解除",()=>bulk(false)),toggleFilter),filterBox,
      changeList,controls,subject,message,commit);
    if(merging)work.append(btn("マージを中止",()=>change("abortMerge","マージを中止")));
    if(d.ongoing)work.append(row(d.ongoing,...[["続行","--continue"],["スキップ","--skip"],["中止","--abort"]].map(([name,op])=>{
      const b=btn(name,()=>change(op,name));b.disabled=op==="--continue"&&conflict;return b
    })));
    work.ondragover=e=>{e.preventDefault();work.classList.add("gitDrop")};
    work.ondragleave=()=>work.classList.remove("gitDrop");
    work.ondrop=async e=>{
      work.classList.remove("gitDrop");e.preventDefault();
      if(e.dataTransfer.files.length===1)upload(await call("drop",{},Array.from(e.dataTransfer.files)));
      else toast("ファイルまたはフォルダを1件ずつ指定してください。")
    };
    work.onshow=()=>{
      const selected=entries.find(r=>r.path===focusPath&&!r.tr.hidden)||entries.find(r=>!r.tr.hidden);
      if(selected)choose(selected);else empty("変更はありません。")
    };

    const base=input("基準のコミット ID","HEAD^"),target=input("比較先のコミット ID","HEAD"),path=input("ファイルの相対パス");
    const historyList=el("div","gitFileList gitResizable"),files=stack(),revision=input("コミット ID・ブランチ名・タグ名","HEAD");
    const tagTarget=input("対象コミット","HEAD"),tag=input("タグ名"),note=input("注釈（任意）","",true);
    let historyIndex=0,historyVersion=0;
    async function between(){
      const changes=await request("between",{base:base.value,target:target.value});
      files.replaceChildren(muted(base.value+" → "+target.value),itemsList("between",changes))
    }
    async function operate(action,id=revision.value){
      const info=await request("revision",{revision:id}),name=info.id;
      const apply=(extra={},required)=>change(action,action+" を実行",{name,revision:info.id,...extra},required);
      if(action==="reset"||action==="squash"){
        const reset=action==="reset",field=reset?select(["soft","mixed","hard"]):input("新しいコミットメッセージ","",true);
        const dlg=modal(reset?"Reset":"Squash",stack(code(name),muted(reset?"Soft は HEAD、Mixed はさらにステージ、Hard は作業ツリーも変更します。Hard では衝突する未追跡ファイルも失われます。":"指定したコミットから HEAD までをまとめます。"),field),[
          primary("確認",()=>{dlg.close();return apply({mode:field.value,value:field.value},d.branch||"HEAD")})]);
        return
      }
      if(info.parents.length<2)return apply();
      const parent=select(info.parents);
      const dlg=modal("基準にする親コミット",parent,[primary("確認",()=>{dlg.close();return apply({name:name+"　親 "+parent.value,parent:parent.selectedIndex+1})})])
    }
    async function metadata(c,index){
      const meta=await request("metadata",{index});
      const action=await call("commitWindow",{title:"コミット "+c.ID.slice(0,8),fields:meta,dark:body.classList.contains("dark")});
      if(!action)return;
      if(latest!==d||active||topDialog())return toast("現在の履歴からコミットを選び直してください。","WARNING");
      openPage("git");if(t.index!==1)t.show(1);
      if(action==="compare"){base.value=c.ID;target.value="HEAD";return between()}
      if(action==="tag")return openTags(c.ID);
      return operate(action,c.ID)
    }
    async function selectCommit(c,index){
      const seq=++historyVersion;
      revision.value=tagTarget.value=c.ID;historyIndex=index;
      historyList.querySelector(".active")?.classList.remove("active");historyList.children[index]?.classList.add("active");
      const changes=await request("commitFiles",{index});
      if(seq!==historyVersion||latest!==d||t.index!==1)return;
      files.replaceChildren(row(btn("コミットの詳細",()=>metadata(c,index)),muted(changes.length+" ファイル")),itemsList("commitFiles",changes))
    }
    function logList(commits){
      d.commits=commits;historyList.replaceChildren();
      commits.forEach((c,index)=>{
        const b=btn(c.件名,()=>selectCommit(c,index),"ghost gitHistoryItem");
        b.append(muted(c.ID.slice(0,8)+"　"+c.作成者),muted(c.日時));b.dataset.hint=c.ID;
        b.ondblclick=()=>metadata(c,index).catch(fail);
        historyList.append(b)
      });
      if(commits.length)historyList.children[Math.min(historyIndex,commits.length-1)].click();
      else{files.replaceChildren();empty("履歴はありません。")}
    }
    async function log(file){
      const id=++historyVersion;
      historyList.replaceChildren(muted("履歴を読み込んでいます…"));files.replaceChildren();empty();
      try{
        const results=await request("log",{target:target.value,path:file});
        if(id!==historyVersion||latest!==d)return;
        historyMode.textContent=file?"ファイル履歴　"+file:"通常履歴";historyIndex=0;
        d.commits=results;
        if(t.index===1)logList(results)
      }catch(err){if(id===historyVersion)historyList.replaceChildren(muted(err.message))}
    }
    const actions=el("details","gitActions",el("summary","","コミットの操作"),revision,row(...["cherry-pick","revert","squash","reset"].map(a=>btn(a,()=>operate(a)))));
    const historyMode=muted("通常履歴");
    history.replaceChildren(row(base,target,btn("比較",between)),historyMode,row(path,btn("ファイル履歴",()=>log(path.value)),btn("通常履歴",()=>{path.value="";return log("")})),actions,historyList,files);
    history.onshow=()=>{if(!path.value)path.value=focusPath;if(d.commits)logList(d.commits);else log("")};
    const refs=select([]),summary=muted(""),branchFiles=stack(),branchName=input("新しい名前・チェックアウト先"),force=check("未マージでも削除");
    refs.add(new Option("比較するブランチを選択",""));
    d.refs.forEach((v,i)=>{if(i!==d.currentRef)refs.add(new Option(v,String(i)))});
    if(comparedBranch&&d.refs.includes(comparedBranch))refs.value=String(d.refs.indexOf(comparedBranch));
    const refAction=(action,label,value)=>change(action,label,{index:Number(refs.value),name:d.refs[refs.value],value,force:force.box.checked},action==="deleteBranch"?d.refs[refs.value]:undefined);
    const merge=primary("現在のブランチにマージ",()=>refAction("merge","マージ")),rebase=btn("Rebase",()=>refAction("rebase","リベース"));
    const local=row(btn("名前を変更",()=>refAction("rename","名前を変更",branchName.value)),force,
      btn("ローカルを削除",()=>refAction("deleteBranch",force.box.checked?"強制削除":"ブランチを削除")));
    const tracking=row(btn("追跡を開始",()=>refAction("track","リモートをチェックアウト",branchName.value)),
      btn("リモートを削除",async()=>{
        const index=Number(refs.value),name=await request("remotePreview",{index});
        return change("remoteDelete","リモートブランチを削除",{index,name},name)
      }));
    branches.replaceChildren(refs,summary,branchFiles,row(merge,rebase),branchName,local,tracking);
    async function compareBranch(){
      const id=refs.value;comparedBranch=d.refs[id]||"";
      tracking.hidden=!id||d.localRefs[id];local.hidden=!id||!d.localRefs[id];branchName.hidden=!id;
      merge.disabled=rebase.disabled=true;branchFiles.replaceChildren();summary.textContent="";
      if(!id)return empty("比較するブランチを選択してください。");
      const comparison=await request("branchFiles",{index:Number(id),summary:true});
      if(id!==refs.value||latest!==d||t.index!==2)return;
      merge.disabled=rebase.disabled=!comparison.behind||blocked||d.work.some(([type])=>type!=="?")||d.staged.length>0;
      summary.textContent="現在のみ "+comparison.ahead+" 件 ／ 比較先のみ "+comparison.behind+" 件";
      branchFiles.replaceChildren(itemsList("branchFiles",comparison.rows))
    }
    branches.onshow=refs.onchange=()=>compareBranch().catch(fail);
    const memo=input("退避の件名"),untracked=check("未追跡ファイルも含める"),restoreIndex=check("ステージ状態も復元",true);
    const put=primary("変更を退避",()=>change("stash","変更を退避",{value:memo.value,untracked:untracked.box.checked}));
    function canStash(){put.disabled=blocked||!d.head||(!d.staged.length&&!d.work.some(([kind])=>kind!=="?"||untracked.box.checked))}
    untracked.box.onchange=canStash;canStash();ctrlEnter(memo,()=>put.click());
    const stashFiles=stack(),stashList=el("div","gitFileList");
    let stashVersion=0;
    function fillStash(){
      stashList.replaceChildren();
      d.stash.forEach((s,index)=>{
      const b=btn(s.参照+"　"+s.件名,async()=>{
        const id=++stashVersion;
        stashList.querySelector(".active")?.classList.remove("active");b.classList.add("active");
        const values=await request("stashFiles",{index});
        if(id!==stashVersion||t.index!==3||latest!==d)return;
        const restore=btn("復元",()=>change("restore","退避を復元",{index,name:s.件名,restoreIndex:restoreIndex.box.checked}));
        restore.disabled=blocked;
        stashFiles.replaceChildren(row(restore,btn("削除",()=>change("drop","退避を削除",{index,name:s.参照+" "+s.件名},s.参照))),itemsList("stashFiles",values))
      },"ghost");
      b.dataset.hint=s.ID;stashList.append(b)
      })
    }
    stash.replaceChildren(stashList,restoreIndex,stashFiles,memo,row(untracked,put));
    stash.onshow=async()=>{
      if(!d.stash){
        stashList.replaceChildren(muted("退避を読み込んでいます…"));
        try{d.stash=await request("stashList")}
        catch(err){stashList.replaceChildren(muted(err.message));return}
        if(latest!==d)return;
        fillStash()
      }
      if(t.index!==3)return;
      if(stashList.firstChild)stashList.firstChild.click();else empty("退避はありません。")
    };
    function openTags(id="HEAD"){
      tagTarget.value=id;
      const dlg=modal("タグ",stack(tagTarget,tag,note,primary("タグを作成",()=>{
        dlg.close();return change("tag","タグを作成",{revision:tagTarget.value,value:tag.value,note:note.value})
      }),columns(["名前","種類","件名",""],d.tags.map((v,i)=>[v.名前,v.種類,v.件名,d.remote.length?btn("送信",()=>{
        const target=select(Array.from(remote.options,o=>o.text),remote.value);
        const send=()=>{choose?.close();dlg.close();return change("tagPush","タグを送信",{index:i,remote:target.selectedIndex,name:v.名前+" → "+target.value})};
        let choose;
        if(target.length===1)return send();
        choose=modal("送信先を選択",stack(title(v.名前),target),[btn("キャンセル",()=>choose.close()),primary("次へ",send)])
      }):""]))));
      tag.focus()
    }
    t.panels[t.index].onshow?.();update()
  }
  window.addEventListener("preferences",e=>{
    if(e.detail.シートを含む!==prefs.シートを含む||e.detail.VBA保存差分を無視!==prefs.VBA保存差分を無視)refreshView?.()
  });
  return group
}
boot().catch(fail);
