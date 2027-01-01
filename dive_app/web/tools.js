"use strict";
function sqlPage(){
  const t=tabs("定義取得","比較","権限設定","移行","履歴");
  ["snapshot","compare","permissions","migrate"].forEach((action,i)=>t.panels[i].append(sqlForm(action,i===0?t:null)));
  return t
}
let sqlSlot=0;
function sqlForm(action,t){
  const slot=++sqlSlot;
  if(!init.servers.length)return card(title("SQL接続先がありません"),muted("接続設定を確認してください。"));
  const servers=init.servers.map(s=>s.name+(s.prod?"（本番）":"")),src=select(servers),dst=select(servers);
  dst.selectedIndex=Math.min(1,servers.length-1);
  const envs=["入力どおり","開発","UAT","本番"],left=select(envs),right=select(envs);
  const compare=action==="compare",migration=action==="migrate",grant=action==="permissions";
  const area=input(migration?"移行元・移行先・前方一致をタブ区切りで入力":"データベース.スキーマ.オブジェクト名　（1行に1件）","",true);
  area.rows=6;area.className="mono";
  const dry=check("dry-run（試行）",true),user=input("付与先のユーザー・ロール"),verb=select(["GRANT","DENY","REVOKE"]);
  const rights=["自動","SELECT","EXECUTE","INSERT","UPDATE","DELETE","VIEW DEFINITION"].map((s,i)=>check(s,i===0));
  rights.forEach((x,i)=>x.box.onchange=()=>{if(i&&x.box.checked)rights[0].box.checked=false;else if(!i&&x.box.checked)rights.slice(1).forEach(v=>v.box.checked=false)});
  const extract=check("定義抽出",true),apply=check("定義反映"),swap=check("データ入替"),mode=select(init.modes);
  const dir=input("ログ・バックアップの保存先",prefs.保存先),out=stack();
  const root=card(row(title(migration?"移行対象":grant?"対象と権限":"対象オブジェクト"),space(),
    migration?"移行元":"接続先",src,compare&&left,(migration||compare)&&(migration?"移行先":"比較先"),(migration||compare)&&dst,compare&&right),area);
  if(grant)root.append(row(user,verb),row(...rights));
  if(migration)root.append(row(extract,apply,swap,mode),row(btn("Excel読込",async()=>{
    const file=await call("pick",{mode:"file"});if(file)area.value=await call("sql",{action:"excel",file})
  }),btn("ひな形出力",()=>saveDialog("ひな形出力",d=>call("sql",{action:"template",...d}),false))));
  if(migration||grant)root.append(row(dir,btn("参照…",async()=>dir.value=await call("pick",{mode:"folder"})||dir.value),dry));
  function showObjects(records){
    const view=stack();
    const save=action=>saveDialog("SQL結果の出力",d=>call("sql",{slot,action,...d}),false);
    if(!records.length){out.replaceChildren(muted("結果はありません。"));return}
    if(!compare){
      const report=el("div","rv");
      showSQLObjects(report,records);
      out.replaceChildren(card(end(btn("全ファイル出力",()=>save("save")),primary("HTML出力",()=>save("html"))),report));
      out.scrollIntoView();return
    }
    const chooser=picker(records.map(v=>v.入力),i=>{
      const item=records[i],a=item.基準.ファイル,b=item.比較対象?.ファイル;
      const names=[...new Set([...Object.keys(a),...Object.keys(b||{})])],field=select(names),display=stack();
      field.onchange=()=>{
        const val=x=>typeof x==="object"?JSON.stringify(x,null,2):x??"";
        const left=val(a[field.value]),right=val(b?.[field.value]);
        display.replaceChildren(b?el("div","split half",stack(title("基準"),viewer(left)),stack(title(left===right?"同一":"比較対象"),viewer(right))):viewer(left));
      };
      field.onchange();view.replaceChildren(field,display)
    });
    out.replaceChildren(card(row(title("結果　"+records.length+" 件"),space(),btn("全ファイル出力",()=>save("save")),primary("HTML出力",()=>save("html"))),split(chooser,view)));
    out.scrollIntoView()
  }
  const perform=async kind=>{
    const d={slot,action:kind,src:src.selectedIndex,dst:dst.selectedIndex,paths:area.value,left:left.value,right:right.value,principal:user.value,
      verb:verb.value,rights:rights.filter(v=>v.box.checked).map(v=>v.textContent),dry:dry.box.checked,output:dir.value,
      extract:extract.box.checked,apply:apply.box.checked,swap:swap.box.checked,mode:mode.value};
    if(["grant","migrate"].includes(kind)){
      const server=init.servers[kind==="grant"?d.src:d.dst];
      const text=server.name+(server.prod?"（本番）":"")+"\n"+(grant?d.verb+" "+d.rights.join(", ")+" → "+d.principal:[d.extract&&"定義抽出",d.apply&&"定義反映",d.swap&&d.mode].filter(Boolean).join(" / "))+"\n"+d.paths;
      if(!await confirmAction(d.dry?"試行":"変更を実行",text,d.dry?"":server.name))return;
      if(!d.dry)d.confirm=server.name
    }
    return run("SQL処理",async()=>{
      let records=await call("sql",d);
      if(records?.result?.large&&await confirmAction("続行","大容量テーブルが含まれます。\n"+records.result.large.join(" / ")))records=await call("sql",{...d,large:true});
      if(kind==="snapshot"||kind==="compare"){
        showObjects(records);if(t)await remember("sql","定義取得",{paths:d.paths,connection:init.servers[d.src].key},records.length)
        if(records.some(r=>r.基準.ファイル["取得エラー.txt"]||r.比較対象?.ファイル["取得エラー.txt"]))return "定義を取得できない項目があります。取得エラーを確認してください。"
      }else{out.replaceChildren(card(title("実行結果"),viewer(records)));out.scrollIntoView()}
    })
  };
  root.append(end(btn("クリア",()=>{area.value="";out.replaceChildren()}),
    grant&&btn("現在の権限を確認",()=>perform("permissions")),migration&&btn("事前確認",()=>perform("preview")),
    primary(({snapshot:"取得",compare:"比較実行",permissions:"権限を設定",migrate:"移行を実行"})[action],()=>perform(grant?"grant":action))));
  if(t)historyPanel("sql",t.panels[4],o=>{area.value=o.paths;src.selectedIndex=Math.max(0,init.servers.findIndex(v=>v.key===o.connection));t.show(0)});
  const read=pathCard("保存したSQL結果を読み込む",false,"SQL結果のHTMLまたはフォルダ");
  read.append(end(btn("読み込む",async()=>showObjects(await call("sql",{slot,action:"load",file:read.box.value,compare})))));
  return stack(root,out,!grant&&!migration&&read)
}

function gitPage(){
  const repo=input("ローカルリポジトリ"),t=tabs("変更","履歴","ブランチ比較","退避","タグ"),[work,history,branches,stash,tags]=t.panels;
  const message=input("コミットメッセージ","",true),head=row();
  function request(action,extra={}){return call("git",{action,repo:repo.value,...extra})}
  async function change(action,label,extra={}){
    if(action!=="refresh"&&!await confirmAction(label,repo.value+"\n"+(extra.value||extra.name||label)))return;
    await run(label,async()=>{render(await request(action,extra));if(action==="commit")message.value=""})
  }
  const refresh=()=>change("refresh","変更一覧の更新");
  function changes(group,items,stage=""){
    const checks=items.map(()=>check(""));
    const click=async index=>{
      const data=await request("diff",{group,index});
      const area=stack();modal(items[index][1],stack(muted(data.warning),area));
      for(const [name,rows] of data.files)area.append(title(name),diffTable(rows));
    };
    const table=columns(stage?["","種類","ファイル"]:["種類","ファイル"],items.map(([type,path],i)=>
      [...(stage?[checks[i]]:[]),type,btn(path,()=>click(i),"ghost")]));
    const label=stage==="stage"?"ステージ":"解除";
    const report=btn("HTML出力",()=>saveDialog("Git差分の出力",extra=>request("report",{group,...extra}),false));
    return stack(table,items.length>0&&end(report),stage&&end(btn("すべて選択",()=>checks.forEach(c=>c.box.checked=true)),
      btn(label,()=>change(stage,label,{selection:checks.flatMap((c,i)=>c.box.checked?[i]:[])}))))
  }
  async function files(action,index,view){
    view.replaceChildren(changes(action,await request(action,{index})))
  }
  function render(d){
    const branch=select(d.branches,d.branch),remote=select(d.remote),newBranch=input("新しいブランチ名"),memo=input("退避の件名");
    head.replaceChildren(icon("code-branch"),branch,muted("↑ "+d.ahead+"　↓ "+d.behind),space());
    branch.onchange=()=>change("switch","切り替え",{index:branch.selectedIndex,name:branch.value});
    if(d.remote.length)head.append(remote,...["Fetch","Pull","Push"].map(label=>btn(label,()=>change(label.toLowerCase(),label,{index:remote.selectedIndex,name:remote.value}))));
    const conflict=d.conflicts.map((v,index)=>row(v.パス,space(),...["現在","相手"].map((side,i)=>btn(side+"を採用",()=>change("resolve",side+"を採用",{index,name:v.パス,other:!!i})))));
    if(d.ongoing)conflict.push(row(d.ongoing,...["--continue","--skip","--abort"].map(action=>btn(action,()=>change(action,action)))));
    work.replaceChildren(card(...conflict,
      el("div","split half",stack(title("未ステージ　"+d.work.length),changes("work",d.work,"stage")),
        stack(title("ステージ済み　"+d.staged.length),changes("staged",d.staged,"unstage"))),
      message,end(primary("コミット",()=>change("commit","コミット",{value:message.value})))));
    const detail=stack();
    const base=input("基準のコミット ID"),target=input("比較先のコミット ID","HEAD");
    const actions=select(["詳細を表示","cherry-pick","revert"]);
    const commitAction=(c,i)=>actions.selectedIndex?change(actions.value,actions.value,{index:i,name:c.ID+" "+c.件名}):files("commitFiles",i,detail);
    history.replaceChildren(card(row(base,target,btn("比較",async()=>detail.replaceChildren(changes("between",await request("between",{base:base.value,target:target.value}))))),
      row("コミット ID をクリックしたとき",actions),columns(["コミット","日時","作成者","件名"],d.commits.map((c,i)=>[btn(c.ID.slice(0,8),()=>commitAction(c,i)),c.日時,c.作成者,c.件名])),detail));
    const tag=input("タグ名"),note=input("注釈（任意）"),commit=select(d.commits.map(c=>c.ID.slice(0,8)+" "+c.件名));
    commit.className="fill";
    tags.replaceChildren(card(row(commit,tag,note,primary("タグを作成",()=>change("tag","タグを作成",{index:commit.selectedIndex,value:tag.value,note:note.value}))),
      columns(["名前","種類","件名",""],d.tags.map((v,i)=>[v.名前,v.種類,v.件名,d.remote.length?btn("送信",()=>change("tagPush","タグを送信",{index:i,remote:remote.selectedIndex,name:v.名前+" → "+remote.value})):""]))));
    const refs=select(d.refs),area=stack();
    branches.replaceChildren(card(row(newBranch,btn("作成",()=>change("branch","ブランチ作成",{value:newBranch.value}))),
      row(title(d.branch||"HEAD"),"→",refs,space(),btn("リベース",()=>change("rebase","リベース",{index:refs.selectedIndex,name:refs.value})),btn("マージ",()=>change("merge","マージ",{index:refs.selectedIndex,name:refs.value})),primary("比較",()=>files("branchFiles",refs.selectedIndex,area))),area));
    const items=stack();
    stash.replaceChildren(card(row(memo,primary("変更を退避",()=>change("stash","未追跡を含めて退避",{value:memo.value}))),
      ...d.stash.map((s,i)=>row(btn(s.参照,()=>files("stashFiles",i,items)),s.件名,space(),btn("復元",()=>change("restore","退避を復元",{index:i,name:s.件名})))),items))
  }
  const browse=async()=>{const path=await call("pick",{mode:"folder"});if(path){repo.value=path;await refresh()}};
  const clone=()=>{
    const url=input("URL または共有パス"),dest=input("保存先（新しいフォルダ）");
    const dialog=modal("クローン",stack(url,dest),[primary("クローン",async()=>{repo.value=dest.value;dialog.close();await change("clone","クローン",{value:url.value})})])
  };
  const group=stack(row(repo,btn("参照…",browse),btn("クローン",clone),primary("更新",refresh)),head,t);
  group.classList.add("fill");return group
}
boot().catch(fail);
