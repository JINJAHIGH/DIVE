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
  const schema=input("スキーマ（空欄で維持）"),env=select(envs),side=select(["移行元","移行先"]);
  const hints=el("datalist");hints.id="schemas"+slot;schema.setAttribute("list",hints.id);
  const roles=el("datalist");roles.id="roles"+slot;user.setAttribute("list",roles.id);
  for(const s of init.schemas)hints.append(new Option(s,s));
  for(const s of init.roles)roles.append(new Option(s,s));
  root.append(hints,roles,el("details","",el("summary","","一括変更"),row(migration&&side,schema,env,btn("入力に反映",async()=>{
    area.value=await call("sql",{action:"rewrite",side:side.selectedIndex?"target":"source",schema:schema.value,environment:env.value,paths:area.value,migration})
  }))));
  if(migration){
    const from=input("移行元"),to=input("移行先（省略可）"),prefix=check("前方一致");
    root.append(row(from,to,prefix,btn("行を追加",()=>{
      if(!from.value.trim())throw Error("移行元を入力してください。");
      area.value+=(area.value?"\n":"")+[from.value,to.value,Number(prefix.box.checked)].join("\t");from.value=to.value=""
    }),btn("Excel出力",()=>saveDialog("移行対象を出力",d=>call("sql",{...d,action:"excelSave",paths:area.value}),false))))
  }
  function sqlResult(records){
    const result=stack(),detail=stack();
    if(records.audit){
      const only=check("指定ロールのみ"),roles=()=>user.value.toLowerCase().split(",").map(s=>s.trim());
      let current=0;
      function show(i){
        current=i;const item=records.result[i];
        function table(values){
          if(!values)return muted("対象外・未取得");
          const rows=values.filter(r=>!only.box.checked||roles().includes(String(r.ロール名).toLowerCase()));
          const keys=[...new Set(rows.flatMap(r=>Object.keys(r)))];
          return rows.length?columns(keys,rows,r=>keys.map(k=>r[k])):muted("該当なし")
        }
        detail.replaceChildren(title(item.名前),muted(item.詳細),title("変更前"),table(item.変更前),title(item.判定==="ROLLBACK"?"変更後（試行）":"変更後"),table(item.変更後))
      }
      only.box.onchange=()=>show(current);
      if(records.result.length)result.append(row(only,btn("監査記録をコピー",()=>call("clipboard",{text:records.audit}))),
        split(picker(records.result.map(r=>r.判定+"　"+r.名前),show),detail))
    }else if(records.items?.length){
      const changed=check("差分のみ"),area=stack();let ticket=0;
      const fill=()=>{
        const list=records.items.filter(r=>!changed.box.checked||r.diff!=="同一");
        detail.replaceChildren();ticket++;
        area.replaceChildren(split(picker(list.map(r=>r.diff+"　"+r.name),async i=>{
          const r=list[i],id=++ticket,rows=await call("sqlDiff",{before:r.before,after:r.after});
          if(id!==ticket)return;
          detail.replaceChildren(muted([r.dst+" ← "+r.src,...r.warnings,r.error].filter(Boolean).join("\n")),diffTable(rows,"定義.sql"));
          const d=r.data;
          if(d)detail.append(title("データ差分"),muted("追加 "+d.added+"　削除 "+d.removed+"　変更 "+d.changed+(d.truncated?"（表示上限）":"")),
            columns(["状態",...d.columns],d.details,([a,b])=>[!a?"追加":!b?"削除":"変更",...d.columns.map((_,j)=>a&&b&&a[j]!==b[j]?a[j]+" → "+b[j]:(b||a)[j])]))
        }),detail))
      };changed.box.onchange=fill;fill();result.append(changed,area)
    }
    if(!result.childNodes.length)result.append(viewer(records));
    else result.append(el("details","",el("summary","","実行記録"),viewer(records.log||records.error||"")));
    return result
  }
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
      field.onchange=async()=>{
        const val=x=>typeof x==="object"?JSON.stringify(x,null,2):x??"";
        const left=val(a[field.value]),right=val(b?.[field.value]);
        const current=field.value;
        const rows=b?await call("sqlDiff",{before:left,after:right}):[];
        if(current===field.value)display.replaceChildren(...(b?[diffTable(rows,current),el("div","split half",stack(title("基準"),viewer(left)),stack(title(left===right?"同一":"比較対象"),viewer(right)))]:[viewer(left)]));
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
      }else{out.replaceChildren(card(title("実行結果"),sqlResult(records)));out.scrollIntoView()}
    })
  };
  root.append(end(btn("クリア",()=>{area.value="";out.replaceChildren();return call("sql",{slot,action:"clear"})}),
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
  async function change(action,label,extra={},required){
    if(!repo.value.trim())throw Error("リポジトリを指定してください。");
    if(action!=="refresh"&&!await confirmAction(label,[repo.value,extra.name,extra.value].filter(Boolean).join("\n"),required))return;
    await run(label,async()=>{const d=await request(action,extra);render(d);
      if(["refresh","clone"].includes(action))await remember("git","開く",{paths:repo.value},d.work.length);
      if(["commit","selectedCommit","amend"].includes(action))message.value=""})
  }
  const refresh=()=>change("refresh","変更一覧の更新");
  const selection={};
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
  function upload(){
    const src=pathCard("取り込み元"),dest=input("保存先の親フォルダ（空欄でリポジトリ直下）");
    const dlg=modal("ファイル・フォルダの取り込み",stack(src,row(dest,btn("参照…",async()=>dest.value=await call("pick",{mode:"folder"})||dest.value)),
      muted("同名フォルダは取り込み元に合わせて同期します。取り込み元にないファイルは削除対象です。")),[primary("差分を確認",async()=>{
      const {destination,...groups}=await request("uploadPreview",{source:src.box.value,destination:dest.value});
      const lines=Object.entries(groups).flatMap(([k,paths])=>paths.map(p=>k+"　"+(p||destination)));
      if(!lines.length){toast("変更はありません。");return}
      dlg.close();await change("upload","取り込みを実行",{destination,name:[src.box.value,"→ "+destination,...lines].join("\n")})
    })])
  }
  function changes(group,items,stage=""){
    const checks=items.map(()=>check(""));
    if(stage)selection[group]=()=>checks.flatMap((c,i)=>c.box.checked?[i]:[]);
    const click=async index=>{
      const data=await request("diff",{group,index});
      const area=stack();const dlg=modal(items[index][1],stack(muted(data.warning),area));
      if(group==="work"){
        const [type,path]=items[index],actions=row(btn("行を選んでステージ",()=>lineStage(index,path)));
        if(type==="?"){
          const ignore=(p,folder)=>btn((folder?"フォルダ":"ファイル")+"を無視",()=>{dlg.close();return change("ignore","無視ルールを追加",{path:p,folder,name:p})});
          actions.append(ignore(path,false));if(path.includes("/"))actions.append(ignore(path.slice(0,path.lastIndexOf("/")),true))
        }
        area.append(actions)
      }
      for(const [name,rows] of data.files)area.append(title(name),diffTable(rows,name));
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
    head.append(btn("Explorer",()=>call("folder",{path:repo.value})),btn("VS Code",()=>request("code")));
    branch.onchange=()=>change("switch","切り替え",{index:branch.selectedIndex,name:branch.value});
    if(d.remote.length)head.append(remote,...["Fetch","Pull","Push"].map(label=>btn(label,()=>change(label.toLowerCase(),label,{index:remote.selectedIndex,name:remote.value}))));
    const conflict=d.conflicts.map((v,index)=>row(v.パス,space(),...["現在","相手"].map((side,i)=>btn(side+"を採用",()=>change("resolve",side+"を採用",{index,name:v.パス,other:!!i})))));
    if(d.ongoing)conflict.push(row(d.ongoing,...["--continue","--skip","--abort"].map(action=>btn(action,()=>change(action,action)))));
    if(d.merging)conflict.push(btn("マージを中止",()=>change("abortMerge","マージを中止")));
    const chosen=both=>{
      const work=selection.work(),staged=both?selection.staged():[];
      const name=[...work.map(i=>"作業ツリー　"+d.work[i][1]),...staged.map(i=>"ステージ済み　"+d.staged[i][1])].join("\n");
      if(!name)throw Error("対象を選択してください。");
      return {work,staged,both,name}
    };
    const discard=both=>change("discard",both?"ステージも含めて破棄":"未ステージを破棄",chosen(both),d.branch||"HEAD");
    work.replaceChildren(card(...conflict,
      row(btn("ファイル取り込み",upload),space(),btn("未ステージを破棄",()=>discard(false)),btn("ステージも含めて破棄",()=>discard(true))),
      el("div","split half",stack(title("未ステージ　"+d.work.length),changes("work",d.work,"stage")),
        stack(title("ステージ済み　"+d.staged.length),changes("staged",d.staged,"unstage"))),
      message,end(btn("直前を修正",()=>change("amend","直前のコミットを修正",{value:message.value,name:"ステージ済みの変更を含みます。空欄なら元のメッセージを維持します。"})),
        btn("選択分をコミット",()=>change("selectedCommit","選択分をコミット",{...chosen(true),value:message.value})),primary("コミット",()=>change("commit","コミット",{value:message.value})))));
    const detail=stack();
    const base=input("基準のコミット ID"),target=input("比較先のコミット ID","HEAD");
    const actions=select(["詳細を表示","cherry-pick","revert","Squash","Reset"]),path=input("ファイルの相対パス");
    async function commitAction(c,index){
      const name=c.ID+" "+c.件名;
      if(!actions.selectedIndex){
        const meta=await request("metadata",{index});
        await files("commitFiles",index,detail);
        detail.prepend(code(Object.entries(meta).map(([k,v])=>k+"　"+v).join("\n")),btn("IDをコピー",()=>call("clipboard",{text:c.ID})));
        detail.scrollIntoView();return
      }
      const label=actions.value;
      if(label==="Reset"||label==="Squash"){
        const reset=label==="Reset",field=reset?select(["soft","mixed","hard"]):input("新しいメッセージ",c.件名,true);
        const dlg=modal(label,stack(code(name),muted(reset?"hard は作業ツリーの変更も失います。":"選択位置から HEAD までをまとめます。"),field),[primary("確認",()=>{
          dlg.close();return change(label.toLowerCase(),label+" を実行",{index,name,mode:field.value,value:field.value},d.branch||"HEAD")
        })]);return
      }
      const parents=(await request("metadata",{index})).親コミット.split(" ");
      const apply=parent=>change(label,label,{index,name:name+(parent?"　親 "+parent:""),parent});
      if(parents.length<=1)return apply();
      const parent=select(parents),dlg=modal("基準にする親コミット",parent,[primary("確認",()=>{dlg.close();return apply(parent.selectedIndex+1)})])
    }
    async function log(file){
      const commits=await request("log",{path:file,target:target.value});
      render({...d,commits});t.show(1);
      history.querySelector("[data-log]").value=file;
    }
    path.dataset.log="";
    history.replaceChildren(card(row(base,target,btn("比較",async()=>detail.replaceChildren(changes("between",await request("between",{base:base.value,target:target.value}))))),
      row(path,btn("ファイル履歴",()=>log(path.value)),btn("通常履歴",()=>log(""))),
      row("コミット ID をクリックしたとき",actions),columns(["コミット","日時","作成者","件名"],d.commits.map((c,i)=>[btn(c.ID.slice(0,8),()=>commitAction(c,i)),c.日時,c.作成者,c.件名])),detail));
    const tag=input("タグ名"),note=input("注釈（任意）"),commit=select(d.commits.map(c=>c.ID.slice(0,8)+" "+c.件名));
    commit.className="fill";
    tags.replaceChildren(card(row(commit,tag,note,primary("タグを作成",()=>change("tag","タグを作成",{index:commit.selectedIndex,value:tag.value,note:note.value}))),
      columns(["名前","種類","件名",""],d.tags.map((v,i)=>[v.名前,v.種類,v.件名,d.remote.length?btn("送信",()=>change("tagPush","タグを送信",{index:i,remote:remote.selectedIndex,name:v.名前+" → "+remote.value})):""]))));
    const refs=select(d.refs),area=stack();
    branches.replaceChildren(card(row(newBranch,btn("作成",()=>change("branch","ブランチ作成",{value:newBranch.value}))),
      row(title(d.branch||"HEAD"),"→",refs,space(),btn("リベース",()=>change("rebase","リベース",{index:refs.selectedIndex,name:refs.value})),btn("マージ",()=>change("merge","マージ",{index:refs.selectedIndex,name:refs.value})),primary("比較",()=>files("branchFiles",refs.selectedIndex,area))),area));
    const branchName=input("変更後の名前・チェックアウト先"),force=check("未マージでも削除");
    const refAction=(action,label,value)=>change(action,label,{index:refs.selectedIndex,name:refs.value,value,force:force.box.checked},action==="deleteBranch"?refs.value:undefined);
    branches.firstChild.append(row(branchName,btn("名前を変更",()=>refAction("rename","名前を変更",branchName.value)),
      btn("追跡を開始",()=>refAction("track","リモートをチェックアウト",branchName.value))),
      row(force,btn("ローカルを削除",()=>refAction("deleteBranch",force.box.checked?"強制削除":"ブランチを削除")),
      btn("リモートを削除",async()=>{
        const index=refs.selectedIndex,name=await request("remotePreview",{index});
        await change("remoteDelete","リモートブランチを削除",{index,name},name)
      })));
    const items=stack(),untracked=check("未追跡を含む",true),restoreIndex=check("ステージ状態も復元",true);
    stash.replaceChildren(card(row(memo,untracked,primary("変更を退避",()=>change("stash","変更を退避",{value:memo.value,untracked:untracked.box.checked}))),restoreIndex,
      ...d.stash.map((s,i)=>row(btn(s.参照,()=>files("stashFiles",i,items)),s.件名,space(),btn("復元",()=>change("restore","退避を復元",{index:i,name:s.件名,restoreIndex:restoreIndex.box.checked})),btn("削除",()=>change("drop","退避を削除",{index:i,name:s.参照+" "+s.件名},s.参照)))),items))
  }
  const browse=async()=>{const path=await call("pick",{mode:"folder"});if(path){repo.value=path;await refresh()}};
  const clone=()=>{
    const url=input("URL または共有パス"),dest=input("保存先（新しいフォルダ）");
    const browse=btn("親フォルダを選択",async()=>{
      const parent=await call("pick",{mode:"folder"});
      if(!parent)return;
      const name=url.value.trim().split(/[?#]/)[0].replace(/[\\/]+$/,"").split(/[\\/:]/).pop().replace(/\.git$/i,"").replace(/[<>"|*]/g,"_").replace(/[. ]+$/,"");
      dest.value=parent+"\\"+name
    });
    const dialog=modal("クローン",stack(url,row(dest,browse)),[primary("クローン",async()=>{repo.value=dest.value;dialog.close();await change("clone","クローン",{value:url.value})})])
  };
  const recent=async()=>{
    const list=await call("history",{page:"git"});
    const dlg=modal("最近のリポジトリ",list.length?stack(...list.map(r=>btn(r.options.paths,()=>{dlg.close();repo.value=r.options.paths;return refresh()}))):muted("履歴はありません。"),
      [btn("履歴を消去",async()=>{if(await confirmAction("消去","Git の履歴を消去しますか？")){await call("history",{page:"git",record:[]});dlg.close()}})])
  };
  const group=stack(row(repo,btn("最近の場所",recent),btn("参照…",browse),btn("クローン",clone),primary("更新",refresh)),head,t);
  group.classList.add("fill");return group
}
boot().catch(fail);
