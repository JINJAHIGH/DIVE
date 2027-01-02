"use strict";

function ctrlEnter(node,action){
  node.addEventListener("keydown",e=>{
    if(e.ctrlKey&&!e.altKey&&!e.shiftKey&&!e.isComposing&&e.key==="Enter"){
      e.preventDefault();
      if(!e.repeat)Promise.resolve(action()).catch(fail)
    }
  })
}
function adjustable(a,b,ratio=.34){
  const grip=el("div","toolGrip"),box=el("div","toolSplit",a,grip,b);
  function resize(value){
    ratio=Math.max(.16,Math.min(.84,value));
    box.style.gridTemplateColumns='minmax(0,'+ratio+'fr) 10px minmax(0,'+(1-ratio)+'fr)';
    grip.setAttribute("aria-valuenow",Math.round(100*ratio));box.onresizepane?.(ratio)
  }
  resize(ratio);grip.tabIndex=0;grip.setAttribute("role","separator");grip.setAttribute("aria-orientation","vertical");
  grip.onpointerdown=e=>{if(!e.button)grip.setPointerCapture(e.pointerId)};
  grip.onpointermove=e=>{if(grip.hasPointerCapture(e.pointerId))resize((e.clientX-box.getBoundingClientRect().left)/box.clientWidth)};
  grip.onkeydown=e=>{if(["ArrowRight","ArrowLeft"].includes(e.key)){e.preventDefault();resize(ratio+(e.key==="ArrowRight"?.03:-.03))}};
  return box
}
function sqlPage(){
  const tab=tabs("定義取得","権限設定","移行","履歴");
  const forms=["snapshot","permissions","migrate"].map(action=>sqlForm(action,tab));
  forms.forEach((form,i)=>tab.panels[i].append(form));
  // 履歴にも切替処理を通す。結果だけを破棄し、未保存の監査ログは残す。
  let current=0;
  tab.panels.forEach((panel,i)=>{
    const show=panel.onshow;
    panel.onshow=()=>{
      if(current!==i){
        if(current<2)forms[1-current].share(forms[current]);
        forms.forEach(form=>form.leave());
        if(i===2)forms[i].resetServers();
        current=i
      }
      return show?.()
    }
  });
  return tab
}
// 取得結果と移行対象は同じセル選択・コピー操作を使う。仮想スクロール時は行番号で保持する。
function sqlRange(table,{headers,length,read,write,header=false}){
  const body=table.tBodies[0];
  let anchor=null,last=null,drag=false,rect=null;
  const index=row=>Number(row.dataset.row??row.sectionRowIndex);
  const full=()=>[0,0,length()-1,headers.length-1];
  function paint(){
    for(const row of body.rows){
      const i=index(row),inside=rect&&i>=rect[0]&&i<=rect[2];
      for(const cell of row.cells)cell.classList.toggle("rangeCell",!!inside&&cell.cellIndex>=rect[1]&&cell.cellIndex<=rect[3])
    }
  }
  function selectCell(i,j,extend=false){
    if(!length())return;
    i=Math.min(length()-1,Math.max(i,0));j=Math.min(headers.length-1,Math.max(j,0));
    if(!extend||!anchor)anchor=[i,j];
    last=[i,j];
    rect=[Math.min(i,anchor[0]),Math.min(j,anchor[1]),Math.max(i,anchor[0]),Math.max(j,anchor[1])];
    paint()
  }
  function text(){
    const [a,b,c,d]=rect||full(),result=[];
    if(header)result.push(headers.slice(b,d+1).join("\t"));
    for(let i=a;i<=c;i++){
      const fields=[];
      for(let j=b;j<=d;j++)fields.push(read(i,j)??"");
      result.push(fields.join("\t"))
    }
    return result.join("\r\n")
  }
  function clear(){
    if(!write||!rect)return;
    const [a,b,c,d]=rect;
    for(let i=a;i<=c;i++)for(let j=b;j<=d;j++)write(i,j,"");
    table.onedit?.()
  }
  const multiple=()=>rect&&(rect[0]!==rect[2]||rect[1]!==rect[3]);
  function at(target,extend){
    const cell=target.closest("td");if(!cell||!body.contains(cell))return;
    selectCell(index(cell.parentNode),cell.cellIndex,extend)
  }
  table.classList.add("sqlCellGrid");
  if(!write)table.tabIndex=0;
  table.onmousedown=e=>{
    if(e.button)return;
    if(e.shiftKey||!write)e.preventDefault();
    if(!write)table.focus({preventScroll:true});
    drag=true;at(e.target,e.shiftKey)
  };
  table.onmouseover=e=>{if(!(e.buttons&1))drag=false;if(drag)at(e.target,true)};
  table.onmouseup=()=>drag=false;
  table.onfocusin=e=>{if(!drag&&write)at(e.target,false)};
  table.onkeydown=e=>{
    if(e.altKey||e.isComposing)return;
    if(e.ctrlKey&&e.key.toLowerCase()==="a"){
      e.preventDefault();anchor=[0,0];selectCell(length()-1,headers.length-1,true);return
    }
    if(e.ctrlKey)return;
    if(write&&["Delete","Backspace"].includes(e.key)&&(multiple()||e.target.selectionStart===0&&e.target.selectionEnd===e.target.value.length)){
      e.preventDefault();clear();return
    }
    const step=({ArrowDown:[1,0],ArrowUp:[-1,0],ArrowRight:[0,1],ArrowLeft:[0,-1]})[e.key];
    if(!step||write&&!e.shiftKey&&step[1])return;
    e.preventDefault();const [i,j]=last||[0,0];selectCell(i+step[0],j+step[1],e.shiftKey);
    const tr=body.rows[last[0]-(body.rows[0]?index(body.rows[0]):0)];
    if(write&&!e.shiftKey)tr?.fields[last[1]].focus();
    if(tr)tr.cells[last[1]].scrollIntoView({block:"nearest",inline:"nearest"});
    else table.parentNode.reveal?.(last[0])
  };
  table.oncopy=table.oncut=e=>{
    if(!rect||!e.clipboardData)return;
    if(write&&!multiple()&&e.target.selectionStart!==e.target.selectionEnd)return;
    e.preventDefault();e.clipboardData.setData("text/plain",text());
    if(e.type==="cut")clear()
  };
  if(!write)new MutationObserver(paint).observe(body,{childList:true});
  return {text,selectCell,bounds:()=>rect,reset(){drag=false;anchor=last=rect=null;paint()}}
}
function sqlTargets(){
  const body=el("tbody"),labels=["移行元","移行先（省略可）"];
  const table=el("table","migrationRows",el("thead","",el("tr","",...labels.map(x=>el("th","",x)))),body);
  table.title="Excelの2列を貼り付けできます。オブジェクト名は完全一致です。";
  const range=sqlRange(table,{headers:labels,length:()=>body.rows.length,
    read:(i,j)=>body.rows[i].fields[j].value,write:(i,j,v)=>body.rows[i].fields[j].value=v});
  function add(a="",b=""){
    const from=input(labels[0],a),to=input(labels[1],b);
    const tr=el("tr","",el("td","",from),el("td","",to));
    tr.fields=[from,to];body.append(tr);
    tr.oninput=()=>{if(tr===body.lastChild&&(from.value||to.value))add()};
    for(const field of tr.fields)field.onfocus=()=>field.select();
    return tr
  }
  function fill(text){
    body.replaceChildren();range.reset();let prefix=false;
    for(const line of text.split(/\r?\n/))if(line.trim()){
      const [src,dst,p]=line.split("\t");add(src,dst);
      if(p==="1")prefix=true
    }
    if(prefix)toast("移行対象の名前は完全一致で扱います。前方一致の指定は引き継ぎません。");
    add();table.onedit?.()
  }
  const value=()=>[...body.rows].filter(r=>r.fields.some(x=>x.value)).map(r=>r.fields.map(x=>x.value).join("\t")).join("\n");
  table.onpaste=e=>{
    const text=e.clipboardData.getData("text/plain");
    const [index,start]=range.bounds()||[0,0];
    e.preventDefault();
    const lines=text.replace(/\r?\n$/,"").split(/\r?\n/).map(s=>s.split("\t"));
    if(lines.some(l=>l.length+start>2))return toast("移行元と移行先の2列以内で貼り付けてください。");
    lines.forEach((line,i)=>{
      const r=body.rows[index+i]||add();
      line.forEach((v,j)=>r.fields[start+j].value=v)
    });
    if(body.lastChild.fields.some(x=>x.value))add();
    range.selectCell(index,start);range.selectCell(index+lines.length-1,start+Math.max(...lines.map(l=>l.length))-1,true);
    table.onedit?.()
  };
  table.oninput=()=>table.onedit?.();fill("");
  const root=stack(row(btn("行追加",()=>add().fields[0].focus()),btn("削除",()=>{
    const bounds=range.bounds();if(!bounds)return;
    for(let i=bounds[2];i>=bounds[0];i--)body.deleteRow(i);
    if(!body.rows.length||body.lastChild.fields.some(x=>x.value))add();
    range.reset();table.onedit?.()
  }),btn("全削除",()=>fill("")),btn("全行をコピー",()=>call("clipboard",{text:value()}))),el("div","scroll",table));
  return {root,table,value,fill}
}
function sqlGrid(rows,titleText,other,tone,only,header=false){
  const data=rows||[],columnsList=[...new Set([...data,...(other||[])].flatMap(v=>Object.keys(v)))];
  const visible=data.map((r,i)=>({r,i})).filter(({r,i})=>!only||columnsList.some(k=>r[k]!==other?.[i]?.[k]));
  const grid=columns(columnsList,visible,({r,i})=>columnsList.map(k=>
    el("span",other&&r[k]!==other[i]?.[k]?tone:"",String(r[k]??""))));
  const range=sqlRange(grid.querySelector("table"),{headers:columnsList,length:()=>visible.length,header,
    read:(i,j)=>visible[i].r[columnsList[j]]});
  const copy=()=>call("clipboard",{text:range.text()});
  return stack(row(title(titleText),space(),btn("コピー",copy)),rows==null?muted("未取得"):visible.length?grid:muted("該当なし"))
}
function sqlPair(before,after,left,right,only=false,header=false,align=true){
  if(align&&before&&after){
    const key=Object.keys(before[0]||after[0]||{})[0];
    if(key){
      const [a,b]=[before,after].map(rows=>new Map(rows.map(r=>[r[key],r])));
      const keys=[...new Set([...a.keys(),...b.keys()])];
      if(a.size===before.length&&b.size===after.length){
        before=keys.map(k=>a.get(k)||{});after=keys.map(k=>b.get(k)||{})
      }
    }
  }
  const pair=adjustable(sqlGrid(before,left,after,"minus",only,header),sqlGrid(after,right,before,"plus",only,header),.5);
  const tables=pair.querySelectorAll(".sqlCellGrid");
  if(tables.length===2){
    const panes=Array.from(tables,t=>t.parentElement);
    let follower;
    panes.forEach((pane,i)=>pane.addEventListener("scroll",()=>{
      if(pane===follower)return;
      const other=panes[1-i];follower=other;
      other.scrollLeft=pane.scrollLeft;other.scrollTop=pane.scrollTop;
      requestAnimationFrame(()=>{if(follower===other)follower=null})
    }))
  }
  return pair
}
function sqlPreview(records){
  const changed=check("差分・エラーのみ"),detail=stack(),list=stack(),count=muted("");
  let ticket=0;
  function fill(){
    const entries=records.items.filter(r=>!changed.box.checked||r.diff!=="同一");
    count.textContent=entries.length+" / "+records.items.length+"件";detail.replaceChildren();ticket++;
    list.replaceChildren(picker(entries.map(r=>[r.diff,r.kind,r.name].filter(Boolean).join("　")),async i=>{
      const item=entries[i],id=++ticket,rows=await call("sqlDiff",{before:item.before,after:item.after});
      if(id!==ticket)return;
      const d=item.data,tab=tabs("データ差分"+(d?"（"+d.details.length+"）":""),"定義");
      tab.panels[1].append(muted("変更前  移行先　／　変更後  移行元"),diffTable(rows,"定義.sql"));
      if(d){
        const values=side=>d.details.map(pair=>Object.fromEntries(d.columns.map((k,j)=>[k,pair[side]?.[j]??""])));
        tab.panels[0].append(muted("追加 "+d.added+"　削除 "+d.removed+"　変更 "+d.changed+(d.truncated?"（表示上限）":"")),
          sqlPair(values(0),values(1),"移行先","移行元",false,false,false))
      }else{tab.panels[0].append(muted("データ比較の対象外です。"));tab.show(1)}
      detail.replaceChildren(title(item.name),muted([item.dst+" ← "+item.src,...item.warnings,item.error].filter(Boolean).join("\n")),tab)
    }))
  }
  changed.box.onchange=fill;fill();return stack(row(changed,count),adjustable(list,detail,.25))
}
function sqlAudit(records,principal){
  const only=check("指定ロールのみ表示",true),roles=principal.toLowerCase().split(",").map(s=>s.trim()).filter(Boolean);
  const detail=stack(),list=el("div","list"),query=input("絞り込み");
  let index=0;
  const subset=rows=>only.box.checked&&roles.length?rows?.filter(v=>roles.includes(String(v.ロール名).toLowerCase())):rows;
  function show(i){
    index=i;
    for(const node of list.children)node.classList.toggle("active",node.dataset.row===String(i));
    const r=records.result[i],readOnly=r.判定==="確認済み";
    const label=r.判定==="ROLLBACK"?"変更後（試行・未反映）":readOnly?"変更後（読み取りのみ）":"変更後";
    const pair=sqlPair(subset(r.変更前),subset(r.変更後),"変更前",label,false,true);
    if(readOnly){pair.lastChild.inert=true;pair.lastChild.classList.add("sqlReadOnly")}
    detail.replaceChildren(title(r.名前),muted(r.詳細),pair)
  }
  function fill(){
    list.replaceChildren();
    const normalized=rows=>JSON.stringify([...(subset(rows)||[])].sort((a,b)=>String(a.ロール名).localeCompare(b.ロール名)));
    records.result.forEach((r,i)=>{
      const state=["確認済み","エラー","中止"].includes(r.判定)?r.判定:normalized(r.変更前)===normalized(r.変更後)?"差分なし":"差分あり";
      const text=r.名前+"　"+state;
      if(!text.toLowerCase().includes(query.value.toLowerCase()))return;
      const glyph=el("span","sqlStatus",icon(r.判定==="エラー"?"xmark":r.判定==="中止"?"minus":"check"));
      glyph.dataset.status=r.判定;
      const item=btn(row(glyph,text),()=>show(i),"ghost");
      item.title=[r.名前,r.判定,state,r.詳細].filter(Boolean).join("\n");item.dataset.row=i;
      list.append(item)
    });
    const b=list.querySelector('[data-row="'+index+'"]')||list.firstChild;
    if(b)show(Number(b.dataset.row));else detail.replaceChildren(muted("該当なし"))
  }
  only.box.onchange=query.oninput=fill;fill();
  return stack(row(only,btn("監査記録をコピー",()=>call("clipboard",{text:records.audit}))),
    adjustable(stack(query,list),detail,.24))
}
async function sqlBrowse(records,slot,compare){
  const statuses=await call("sql",{action:"statuses",slot});
  const order=select(["名前（昇順）","名前（降順）","更新が新しい順","更新が古い順","サイズが大きい順","サイズが小さい順"]);
  const types=select(["すべての種類",...new Set(records.map(v=>v.基準.種類))]);
  const filter=input("オブジェクト・本文を横断検索"),all=check("すべてのファイルを表示",!compare),count=muted("");
  const scope=select(["名前と本文","名前","本文"]);
  const caseMatch=check("大小文字"),word=check("単語"),wild=check("ワイルドカード",true),details=el("details","",el("summary","","検索条件"),row(scope,caseMatch,word,wild));
  const tree=el("div","sqlTree"),display=stack();let current=0,ticket=0,buttons=[],moveWithin=()=>false;
  function copyMenu(e,name){
    e.preventDefault();
    const d=modal("名前のコピー",code(name),[btn("コピー",async()=>{await call("clipboard",{text:name});d.close()})])
  }
  function fill(){
    const query=filter.value.trim().replace(/[.+^${()|[\]\\]/g,"\\$&");
    const pattern=wild.box.checked?query.replace(/\*+/g,".*").replaceAll("?","."):query.replace(/[?*]/g,"\\$&");
    const token="[\\p{L}\\p{N}_]",match=new RegExp(word.box.checked?"(?<!"+token+")"+pattern+"(?!"+token+")":pattern,caseMatch.box.checked?"u":"iu");
    tree.replaceChildren();buttons=[];ticket++;
    const key=v=>order.selectedIndex<2?v.名前:order.selectedIndex<4?v.変更日時||"":new TextEncoder().encode(v.ファイル["スクリプト.sql"]||"").length;
    const sorted=records.map(({基準},i)=>({i,v:基準,k:key(基準)})).sort((a,b)=>
      (typeof a.k==="number"?a.k-b.k:String(a.k).localeCompare(String(b.k),"ja"))*([1,2,4].includes(order.selectedIndex)?-1:1));
    for(const {i,v} of sorted){
      if(types.selectedIndex&&v.種類!==types.value)continue;
      const r=records[i],node=el("details"),kind=el("span","sqlKind",v.種類||"?");
      kind.dataset.kind=v.種類;
      const summary=el("summary","",kind,compare?r.入力:v.名前);
      summary.title=[v.種類,v.変更日時].filter(Boolean).join("　");summary.oncontextmenu=e=>copyMenu(e,r.入力);
      node.open=true;node.append(summary);
      for(const [name,state] of Object.entries(statuses[i])){
        const a=v.ファイル[name],b=r.比較対象?.ファイル[name];
        if(!all.box.checked&&state==="同じ")continue;
        const text=x=>typeof x==="object"?JSON.stringify(x,null,2):x??"";
        const found=query&&scope.selectedIndex!==1&&[text(a),text(b)].find(value=>match.test(value));
        if(query&&!found&&(scope.selectedIndex===2||!match.test(r.入力+" "+name)))continue;
        const button=btn((state?state+"　":"")+name,async()=>{
          const id=++ticket;buttons[current]?.classList.remove("active");current=buttons.indexOf(button);button.classList.add("active");
          const body=stack(),isTable=Array.isArray(a)||Array.isArray(b),format=select(isTable?["テーブル","JSON"]:["コード"]);
          const changes=check("差分のみ",prefs.表の差分のみ),excerpt=el("div","sqlHit");
          const hits=[];
          if(found){
            const regex=new RegExp(match.source,match.flags+"g");
            [a,b].forEach((value,side)=>{
              const lines=text(value).split("\n");
              for(let n=0;n<lines.length;n++){
                for(const hit of lines[n].matchAll(regex)){
                  if(hit[0])hits.push({side:side?"new":"old",line:n+1,source:lines[n],column:hit.index,length:hit[0].length})
                }
              }
            })
          }
          let position=button.reverseSearch?hits.length-1:0,diff;
          button.reverseSearch=false;
          function showHit(){
            excerpt.hidden=!hits.length;
            if(!hits.length)return;
            const h=hits[position],before=h.source.slice(0,h.column),after=h.source.slice(h.column+h.length);
            const label=(position+1)+" / "+hits.length+"　"+(compare?(h.side==="old"?"基準 ":"比較対象 "):"")+h.line+" 行　";
            const highlight=()=>el("mark","",h.source.slice(h.column,h.column+h.length));
            excerpt.replaceChildren(label,before,highlight(),after);
            if(diff&&(!isTable||format.selectedIndex)){
              diff.jump({side:h.side,line:h.line})
            }else if(!compare&&(!isTable||format.selectedIndex)){
              const pre=body.querySelector("pre");
              if(pre){
                const value=text(a),lines=value.split("\n"),marked=highlight();
                const offset=lines.slice(0,h.line-1).reduce((n,s)=>n+s.length+1,0)+h.column;
                pre.replaceChildren(value.slice(0,offset),marked,value.slice(offset+h.length));
                pre.scrollTop=Math.max(0,marked.getBoundingClientRect().top-pre.getBoundingClientRect().top+pre.scrollTop-pre.clientHeight/2)
              }
            }
          }
          moveWithin=step=>{
            if(id!==ticket||position+step<0||position+step>=hits.length)return false;
            position+=step;showHit();return true
          };
          async function paint(){
            const table=isTable&&!format.selectedIndex;changes.hidden=!table||!compare;
            if(table){
              body.replaceChildren(compare?sqlPair(a,b,"基準","比較対象",changes.box.checked):sqlGrid(a,v.名前));showHit();return
            }
            if(compare){
              const lines=await call("sql",{slot,action:"displayRows",index:i,file:name});
              if(id!==ticket||isTable&&!format.selectedIndex)return;
              diff=diffTable(lines,name);body.replaceChildren(diff);await diff.ready
            }else body.replaceChildren(viewer(text(a)));
            if(id===ticket)showHit()
          }
          changes.box.onchange=format.onchange=()=>paint().catch(fail);
          display.replaceChildren(row(title(name),space(),isTable&&format,changes),muted([v.名前,r.比較対象?.名前].filter(Boolean).join(" ↔ ")),body);
          excerpt.hidden=true;display.insertBefore(excerpt,body);
          await paint()
        },"ghost");
        button.title=name;button.oncontextmenu=e=>copyMenu(e,name);buttons.push(button);node.append(button)
      }
      if(node.childElementCount>1)tree.append(node)
    }
    current=0;count.textContent=tree.childElementCount+" オブジェクト ／ "+buttons.length+" ファイル";
    if(buttons.length)buttons[0].click();else display.replaceChildren(muted("該当するファイルがありません。"))
  }
  scope.onchange=order.onchange=types.onchange=all.box.onchange=filter.oninput=caseMatch.box.onchange=word.box.onchange=wild.box.onchange=fill;
  fill();
  const next=step=>{
    if(!buttons.length||moveWithin(step))return;
    const b=buttons[(current+step+buttons.length)%buttons.length];
    b.reverseSearch=step<0;b.parentElement.open=true;b.click();b.scrollIntoView({block:"nearest"})
  };
  filter.onkeydown=e=>{if(e.key==="Enter")next(e.shiftKey?-1:1)};
  const root=stack(row(order,types,all,space(),count),row(filter,btn("前へ",()=>next(-1)),btn("次へ",()=>next(1))),details,adjustable(tree,display,.28));
  root.classList.add("sqlBrowser");return root
}

let sqlSlot=0;
function serverColor(color,production){
  return color||(production?"#ff2438":"#25f565")
}
function serverOptions(node,servers,compact=false){
  const rich=CSS.supports("appearance","base-select");
  node.classList.add("sqlServer");
  node.replaceChildren();
  if(rich){
    const face=el("button","ghost",el("selectedcontent"));
    face.type="button";node.append(face)
  }
  for(const s of servers){
    const option=new Option(compact?s.name:s.name+" ("+s.address+")",s.key);
    option.dataset.hint=(s.prod?"本番　":"")+s.address+" / "+s.auth+" 認証";
    if(rich){
      const dot=el("i","serverDot");
      dot.style.backgroundColor=serverColor(s.color,s.prod);
      dot.setAttribute("aria-hidden","true");
      const mark=icon("check");mark.dataset.tab="true";draw(mark);mark.classList.add("serverCheck");
      option.prepend(mark,dot)
    }else if(s.prod)option.text="● "+option.text;
    if(s.prod)option.setAttribute("aria-label","本番 "+option.text);
    node.append(option)
  }
  node.onpointerdown=hideHint;
  node.onblur=hideHint
}
function sqlForm(action,t){
  const slot=++sqlSlot;
  const compare=action==="compare",migration=action==="migrate",grant=action==="permissions";
  function environment(initial){
    const group=row();group.value=initial;
    for(const label of ["入力どおり","開発","UAT","本番"]){
      const choice=check(label,label===initial);
      choice.box.type="radio";choice.box.name="sql-"+slot+"-"+initial;
      choice.box.onchange=()=>group.value=label;group.append(choice)
    }
    group.reset=()=>{group.value=initial;group.querySelectorAll("input").forEach(x=>x.checked=x.parentElement.textContent===initial)};
    return group
  }
  const src=select([]),dst=select([]),left=environment("開発"),right=environment("UAT");
  const dry=check("dry-run",true),user=input("ロール名（複数はカンマ区切り）"),verb=select(["GRANT","DENY","REVOKE"]);
  const rights=["自動","SELECT","EXECUTE","INSERT","UPDATE","DELETE","VIEW DEFINITION"].map((s,i)=>check(s,i===0));
  const summary=btn("権限　自動",()=>{
    const previous=rights.map(c=>c.box.checked);
    const popup=modal("権限を選択",stack(...rights),[btn("キャンセル",()=>popup.close()),primary("適用",()=>popup.close("ok"))]);
    popup.addEventListener("close",()=>{
      if(popup.returnValue!=="ok")rights.forEach((c,i)=>c.box.checked=previous[i]);
      summarize()
    })
  });
  function summarize(){
    const values=rights.filter(x=>x.box.checked).map(x=>x.textContent);
    summary.textContent="権限　"+(values.join("、")||"未選択")
  }
  rights.forEach((x,i)=>x.box.onchange=()=>{
    if(i&&x.box.checked)rights[0].box.checked=false;
    else if(!i&&x.box.checked)rights.slice(1).forEach(v=>v.box.checked=false);
    summarize()
  });
  const extract=check("定義抽出",true),apply=check("定義反映"),swap=check("データ入替"),mode=select(init.modes);
  const backup=check("BK作成",true),bkMode=select(["SQL Server上に出力","フォルダに出力"]);
  const dir=input("ログ・バックアップの保存先",prefs.保存先),out=stack(),area=input("DB.スキーマ.オブジェクトを1行に1件入力","",true);
  const count=muted("0 件"),undo=btn("元に戻す",()=>{area.value=previous;countLines()}),targets=migration?sqlTargets():null;
  const read=pathCard("保存したSQL結果を読み込む",false,"SQL結果のHTMLまたはフォルダ");
  const request=(action,data={})=>call("sql",{slot,action,...data});
  const root=stack(),setup=stack(),notice=muted(""),controls=el("fieldset","sqlControls");
  const label={snapshot:"取得",compare:"比較実行",permissions:"権限を設定",migrate:"移行を実行"}[action];
  const start=primary(label,()=>perform(grant?"grant":action)),back=btn("結果に戻る",()=>showResult(true));
  const side=select(["移行元","移行先"]);
  side.setAttribute("aria-label","切替対象");
  src.setAttribute("aria-label",compare?"基準":migration?"移行元":"接続先");
  dst.setAttribute("aria-label",compare?"比較対象":"移行先");
  let schemas=[];
  const serverRow=compare?stack(row("基準",src,left),row("比較対象",dst,right)):
    migration?row(row("移行元",src),row("移行先",dst)):row("接続先",src);
  const log=btn("ログ出力",saveLog);
  let logSource="",servers=[],roles=[],prior=-1,previous="",audit=[],dirty=false,undoTimer,hasResult=false,readiness;
  log.disabled=true;mode.disabled=true;
  left.title=right.title="環境プレフィックス　開発_ / UAT_ / 本番は接頭辞なし";
  root.classList.add("sqlForm");back.hidden=true;
  function syncSelection(){
    const a=servers[src.selectedIndex],b=servers[dst.selectedIndex];
    for(const [node,server] of [[src,a],[dst,b]]){
      node.dataset.hint=node.selectedOptions[0]?.dataset.hint||"";
      node.dataset.production=!!server?.prod
    }
    notice.textContent=!a?"SQL接続先を確認してください。":[a.prod?"接続先が本番です。":"",(compare||migration)&&b?.prod?"対象が本番です。":""].join(" ");
    notice.hidden=!notice.textContent.trim();start.disabled=!a||((migration||compare)&&!b)
  }
  function selectDefaults(){
    const prod=servers.findIndex(s=>s.prod),dev=servers.findIndex(s=>!s.prod);
    src.selectedIndex=Math.max(0,migration?prod:dev);
    dst.selectedIndex=migration?dev:Math.max(0,prod);
    prior=dst.selectedIndex;syncSelection()
  }
  async function refresh(){
    const data=await request("labels");
    const reset=JSON.stringify(servers)!==JSON.stringify(data.servers);
    roles=data.roles;schemas=data.schemas;
    if(reset||!servers.length){
      servers=data.servers;
      for(const node of [src,dst])serverOptions(node,servers);
      selectDefaults();trial();clearPreview()
    }
  }
  function trial(){
    dry.box.checked=true;start.classList.remove("sqlWrite")
  }
  function clearPreview(){
    if(migration||compare){out.replaceChildren();showResult(false);hasResult=false;back.hidden=true}
  }
  src.onchange=left.onchange=right.onchange=()=>{trial();syncSelection();clearPreview()};
  dst.onchange=async()=>{
    const s=servers[dst.selectedIndex];trial();
    if(migration&&s?.prod&&!await confirmAction("本番サーバーの選択",s.name+" / "+s.address+"\n本番サーバーを移行先に選択します。"))dst.selectedIndex=prior;
    prior=dst.selectedIndex;syncSelection();clearPreview()
  };
  dry.box.onchange=async()=>{
    if(!dry.box.checked&&!await confirmAction("dry-runをオフ","実行すると接続先の変更が確定されます。オフにしますか？"))dry.box.checked=true;
    start.classList.toggle("sqlWrite",!dry.box.checked)
  };
  const noBackup=()=>confirmAction("BKなしで実行","移行先のバックアップを作成しません。変更前の定義・データをこの操作から復元できなくなります。");
  backup.box.onchange=async()=>{
    if(!backup.box.checked&&!await noBackup())backup.box.checked=true;
    bkMode.disabled=!backup.box.checked
  };
  swap.box.onchange=()=>mode.disabled=!swap.box.checked;
  function countLines(){
    count.textContent=area.value.split(/\r?\n/).filter(l=>l.trim()).length+" 件";undo.hidden=true
  }
  countLines();area.rows=6;area.className="mono";area.oninput=countLines;
  area.onpaste=e=>{
    const text=e.clipboardData.getData("text/plain");
    if(!text.includes("\t"))return;
    e.preventDefault();area.setRangeText(text.split(/\r?\n/).map(v=>v.split("\t").length===3?v.replaceAll("\t","."):v).join("\n"),area.selectionStart,area.selectionEnd,"end");countLines()
  };
  function rolesDialog(){
    const keys=user.value.split(",").map(s=>s.trim()).filter(Boolean);
    const choices=roles.map(s=>check(s,keys.includes(s))),free=input("ロール名（カンマ区切り）",user.value);
    const names=()=>free.value.split(",").map(s=>s.trim()).filter(Boolean);
    free.oninput=()=>{const selected=names();choices.forEach(c=>c.box.checked=selected.includes(c.textContent))};
    choices.forEach(c=>c.box.onchange=()=>{
      free.value=[...choices.filter(x=>x.box.checked).map(x=>x.textContent),...names().filter(s=>!roles.includes(s))].join(", ")
    });
    const apply=()=>{user.value=names().join(", ");dlg.close()};
    const dlg=modal("権限ロール候補（複数選択）",stack(el("div","stack scroll",...choices),free),[btn("キャンセル",()=>dlg.close()),primary("適用",apply)]);
    ctrlEnter(free,apply)
  }
  function bulkDialog(isSchema){
    const titleText=isSchema?"DB.スキーマ切替":"環境切替";
    const list=schemas.length?schemas:["DB.スキーマ"];
    const choice=select(list),free=input("例："+list[0]);
    choice.setAttribute("aria-label","DB.スキーマを選択");
    free.setAttribute("aria-label","自由入力");
    choice.onchange=()=>free.value=choice.value;
    const radios=["開発","UAT","本番"].map((name,i)=>{
      const label=check(name+"環境",i===0);
      Object.assign(label.box,{type:"radio",name:"bulkEnvironment",value:name});
      return label
    });
    const content=isSchema?stack("DB.スキーマを選択",choice,"自由入力",free):stack(...radios);
    const apply=primary(isSchema?"OK":"一括反映",async()=>{
      const paths=targets?targets.value():area.value;
      const schema=isSchema?free.value.trim()||choice.value:"";
      const environment=isSchema?"入力どおり":radios.find(r=>r.box.checked).box.value;
      const value=await request("rewrite",{side:side.selectedIndex?"target":"source",schema,environment,paths,migration});
      if(!dlg.open)return;
      dlg.close();
      if(value===paths)return toast("変更する名前がありません。");
      previous=paths;
      if(targets)targets.fill(value);
      else{area.value=value;countLines();undo.hidden=false;clearTimeout(undoTimer);undoTimer=setTimeout(()=>undo.hidden=true,10000)}
    });
    const dlg=modal(titleText,content,[btn("キャンセル",()=>dlg.close()),apply]);
    dlg.classList.add("sqlBulk");
    officeKey(isSchema?[choice,free]:radios.map(r=>r.box),()=>apply.click());
    (isSchema?choice:radios[0].box).focus()
  }
  const bulk=row(migration&&side,btn("DB.スキーマ切替",()=>bulkDialog(true)),btn("環境切替",()=>bulkDialog(false)));
  async function saveAs(action,data,ext="xlsx"){
    const name=await request(action,{...data,nameOnly:true});
    const destination=await call("officeSavePath",{name,folder:dir.value,ext});
    if(destination)return request(action,{...data,destination})
  }
  async function saveLog(){
    const text=(migration?"# 移行ログ\n\n":"")+audit.join("\n\n");
    const path=await saveAs("exportLog",{migration,text,source:logSource||"SQL"},"md");
    if(!path)return;
    dirty=false;toast("ログを保存しました。 "+path)
  }
  function showResult(on){
    if(!grant&&!migration)setup.hidden=on;
    if(migration)targets.root.hidden=on;
    out.hidden=!on;back.hidden=on||!hasResult
  }
  async function clear(){
    if(dirty&&!await confirmAction("クリア","未保存のログがあります。保存せずにクリアしますか？"))return;
    area.value=read.box.value=user.value="";countLines();
    side.selectedIndex=verb.selectedIndex=mode.selectedIndex=bkMode.selectedIndex=0;
    rights.forEach((x,i)=>x.box.checked=!i);summarize();left.reset();right.reset();targets?.fill("");
    extract.box.checked=backup.box.checked=true;bkMode.disabled=swap.box.checked=apply.box.checked=false;mode.disabled=true;
    selectDefaults();trial();audit=[];dirty=false;log.disabled=true;hasResult=false;
    out.replaceChildren();showResult(false);await request("clear")
  }
  if(migration){
    targets.table.onedit=clearPreview;
    targets.root.append(row(btn("Excel読込",async()=>{
      const file=await call("pick",{mode:"file"});if(file)targets.fill(await request("excel",{file}))
    }),btn("Excel出力",()=>saveAs("excelSave",{paths:targets.value()})),
      btn("ひな形出力",()=>saveAs("template",{}))));
    mode.title="重複スキップとUPSERTには主キーが必要です。全件入替は移行先の全行を削除します。";
    bkMode.title="SQL Server上に出力すると変更前の対象を別名で保存します。フォルダ出力では定義SQLとデータを保存します。";
    dry.title="定義反映・データ入替をロールバックします。採番・外部処理・ファイルは元に戻りません。"
  }
  const entry=card(row(title(migration?"移行対象":grant?"対象と権限":compare?"SQL Serverのオブジェクトを比較":"SQL Serverから取得"),space(),(migration||grant)&&log,btn("クリア",clear)),
    serverRow,notice,bulk,migration?targets.root:area,!migration&&row(count,undo));
  if(grant){
    entry.append(row(user,btn("ロールを選択",rolesDialog),verb),row(withHelp(summary,"複数選択できます。「自動」は単独で選びます。\nプロシージャ・スカラー関数は EXECUTE、テーブル値関数は SELECT / EXECUTE、テーブル・ビューは SELECT / INSERT / UPDATE / VIEW DEFINITION を指定します。"),btn("権限の説明",()=>modal("権限の説明",stack(muted("GRANT は付与、DENY は拒否、REVOKE は明示した権限設定を解除します。"),muted("SELECT は参照、EXECUTE は実行、INSERT は追加、UPDATE は更新、DELETE は削除、VIEW DEFINITION は定義の参照を許可または制限します。"))))),
      muted("「自動」はオブジェクトの種類に応じて権限を決めます。複数のロール名はカンマで区切ります。"));
    ctrlEnter(user,()=>start.click())
  }
  if(migration)entry.append(row(withHelp(extract,"移行元の定義をSQLファイルに保存します。テーブルのレコードは含みません。"),
    withHelp(apply,"移行先に定義を反映します。既存のテーブルの構造は変更しません。"),
    withHelp(swap,"選んだ方式で移行元のテーブルからデータを転送します。確認画面の表示上限は転送に影響しません。"),
    withHelp(mode,mode.title+" 追記は新しい行を追加し、UPSERTは同じ主キーの行を更新します。")),
    row(withHelp(backup,"dry-runオフ時に移行先の全対象を変更前にバックアップします。失敗した対象は変更しません。"),withHelp(bkMode,bkMode.title)),muted("全件入替は移行先の全行を削除します。試行でも採番や外部処理、出力ファイルは元に戻りません。"));
  if(grant||migration)entry.append(row(dir,btn("参照…",async()=>dir.value=await call("pick",{mode:"folder"})||dir.value),migration?withHelp(dry,dry.title):dry));
  entry.append(end(back,grant&&btn("現在の権限を確認",()=>perform("permissions")),migration&&btn("対象の確認",()=>perform("preview")),start));
  ctrlEnter(migration?targets.table:area,()=>start.click());
  setup.append(entry);controls.append(setup,out);root.append(controls);
  async function showObjects(records){
    if(!records.length){toast("結果はありません。");return}
    const browser=await sqlBrowse(records,slot,compare);
    async function save(html){
      const name=html?await request("htmlName"):"";
      return officeExport(html?"HTML出力":"全ファイル出力",d=>request(html?"html":"save",d),{html,asFile:html,name})
    }
    out.replaceChildren(row(btn("設定画面へ戻る",()=>showResult(false)),btn(compare?"再比較":"再取得",()=>perform(action)),space(),
      btn("全ファイル出力",()=>save(false)),primary("HTML出力",()=>save(true))),browser);
    hasResult=true;showResult(true)
  }
  async function perform(kind){
    await readiness;
    if(active)return;
    const a=servers[src.selectedIndex],b=servers[dst.selectedIndex];
    if(!a||((migration||compare)&&!b))throw Error("接続先を選択してください。");
    const d={src:src.selectedIndex,dst:dst.selectedIndex,sourceKey:a.key,targetKey:migration||compare?b.key:a.key,
      paths:migration?targets.value():area.value,left:compare?left.value:"入力どおり",right:right.value,principal:user.value,
      verb:verb.value,rights:rights.filter(v=>v.box.checked).map(v=>v.textContent),dry:dry.box.checked,output:dir.value,
      extract:extract.box.checked,apply:apply.box.checked,swap:swap.box.checked,mode:mode.value,backup:backup.box.checked,backupMode:bkMode.value};
    if(!d.paths.trim())throw Error("対象を入力してください。");
    if(["grant","migrate"].includes(kind)){
      const server=grant?a:b;
      if(migration&&d.swap&&(a.auth!=="Windows"||b.auth!=="Windows"))throw Error("データ入替には両側でWindows認証を使用してください。");
      if(migration&&!d.dry&&!d.backup&&!await noBackup())return;
      if(!d.output){d.output=await call("pick",{mode:"folder"});if(!d.output)return;dir.value=d.output}
      const text=server.name+" / "+server.address+(server.prod?"（本番）":"")+"\n"+(grant?d.verb+" "+d.rights.join(", ")+" → "+d.principal:
        "移行元 "+a.address+"\n"+[d.extract&&"定義抽出",d.apply&&"定義反映",d.swap&&d.mode,d.backup&&"BK "+d.backupMode].filter(Boolean).join(" / "))+"\n"+d.paths;
      if(!await confirmAction(d.dry?(server.prod?"本番での試行":"試行"):(server.prod?"本番への反映":"変更の確認"),
        text,d.dry?"":server.prod?server.address:server.name,server.prod?"実行先のサーバー名":"実行先の表示名"))return;
      if(!d.dry)d.confirm=server.prod?server.address:server.name
    }
    controls.disabled=true;
    try{
      await run("SQL処理",async()=>{
        const time=recordTime();
        const record=(status,n)=>t&&kind==="snapshot"&&prefs.履歴を保存&&call("history",{page:"sql",record:{
          time,mode:"定義取得",
          status,count:String(n),options:{paths:d.paths,connection:a.key}}});
        let records;
        try{records=await request(kind,d)}
        catch(err){await record(err.cancelled||/中止|キャンセル|cancel/i.test(err.message)?"中止":"失敗",0);throw err}
        if(records?.result?.large){
          const [n,limit]=records.result.large;
          if(!await confirmAction("大容量テーブル",limit.toLocaleString()+" 行を超えるテーブルが "+n+" 件あります。処理を続けますか？"))return "移行を中止しました。";
          records=await request(kind,{...d,large:true})
        }
        if(kind==="snapshot"||kind==="compare"){
          const failures=records.filter(r=>r.基準.ファイル["取得エラー.txt"]||r.比較対象?.ファイル["取得エラー.txt"]).length;
          await showObjects(records);
          await record(failures===records.length?"失敗":failures?"一部成功":"成功",records.length);
          if(failures)return "取得エラー "+failures+" 件 ／ "+records.length+" 件";
          return
        }
        if(kind==="preview"){
          if(!records.ok)throw Error(records.error);
          out.replaceChildren(row(btn("入力に戻る",()=>showResult(false)),btn("再確認",()=>perform("preview"))),sqlPreview(records))
        }else{
          const summary=records.result?.summary;
          const caption=summary?"移行"+(summary.cancelled?"中止":"完了")+"　成功 "+summary.ok+"・失敗 "+summary.error+"・スキップ "+summary.skip:
            grant?"権限"+(kind==="permissions"?"確認":"設定")+"　"+records.result.length+" 件（エラー "+records.result.filter(v=>v.判定==="エラー").length+" 件）"+(kind==="grant"&&d.dry?"　dry-run・未反映":""):"実行結果";
          if(!audit.length)logSource=a.name;
          audit.push(records.audit||[caption,...records.log].join("\n"));dirty=true;log.disabled=false;
          out.replaceChildren(row(title(caption),space(),migration&&btn("入力に戻る",()=>showResult(false))),grant?sqlAudit(records,d.principal):summary?columns(["移行先","操作","結果"],summary.results):viewer(records.result),
            el("details","",el("summary","","実行記録"),viewer(records.log.join("\n"))))
        }
        hasResult=true;showResult(true);out.scrollIntoView({block:"nearest"});
        if(records.result?.summary)return out.querySelector(".row").firstChild.textContent
      })
    }finally{controls.disabled=false}
  }
  if(t&&action==="snapshot")historyPanel("sql",t.panels[3],async(o,execute)=>{
    await readiness;const index=servers.findIndex(v=>v.key===o.connection);
    if(index<0)return toast("履歴の接続先が見つかりません。設定を確認してください。");
    t.show(0);await clear();area.value=o.paths;countLines();src.selectedIndex=index;syncSelection();if(execute)await perform("snapshot")
  });
  if(!grant&&!migration){
    read.append(end(btn("読み込む",async()=>showObjects(await request("load",{file:read.box.value,compare})))));
    setup.append(read)
  }
  root.share=form=>{area.value=form.area.value;countLines();src.value=form.src.value;syncSelection()};
  root.area=area;root.src=src;root.resetServers=selectDefaults;
  root.leave=()=>{
    trial();hasResult=false;out.replaceChildren();showResult(false)
  };
  syncSelection();readiness=refresh().catch(fail);
  window.addEventListener("preferences",e=>{
    if(dir.value===e.detail.保存先)dir.value=prefs.保存先;
    readiness=refresh().catch(fail)
  });
  return root
}
