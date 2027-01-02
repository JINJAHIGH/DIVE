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
        if(current===2)forms.slice(0,2).forEach(form=>form.shareServer(forms[current]));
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
  function text(withHeader=header){
    const [a,b,c,d]=rect||full(),result=[];
    const quote=value=>/["\t\r\n]/.test(value)?'"'+String(value).replaceAll('"','""')+'"':value;
    if(withHeader)result.push(headers.slice(b,d+1).map(quote).join("\t"));
    for(let i=a;i<=c;i++){
      const fields=[];
      for(let j=b;j<=d;j++)fields.push(quote(read(i,j)??""));
      result.push(fields.join("\t"))
    }
    return result.join("\n")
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
    if(!write&&e.ctrlKey&&e.key.toLowerCase()==="c"){
      e.preventDefault();
      if(rect)call("clipboard",{text:text(e.shiftKey)}).catch(fail);
      return
    }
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
  table.dataset.hint="Excelの2列を貼り付けできます。オブジェクト名は完全一致です。";
  const range=sqlRange(table,{headers:labels,length:()=>body.rows.length,
    read:(i,j)=>body.rows[i].fields[j].value,write:(i,j,v)=>body.rows[i].fields[j].value=v});
  function add(a="",b=""){
    const from=input(labels[0],a),to=input(labels[1],b);
    from.placeholder=to.placeholder="";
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
    if(!text)return;
    const lines=[[]];let quoted=false,field="";
    for(let i=0;i<text.length;i++){
      const ch=text[i];
      if(ch==='"'&&(quoted||!field)){
        if(quoted&&text[i+1]==='"'){field+='"';i++}
        else quoted=!quoted
      }else if(!quoted&&"\t\r\n".includes(ch)){
        lines.at(-1).push(field);field="";
        if(ch!=="\t"){
          if(ch==="\r"&&text[i+1]==="\n")i++;
          lines.push([])
        }
      }else field+=ch
    }
    if(lines.at(-1).length||!text.endsWith("\n")&&!text.endsWith("\r"))lines.at(-1).push(field);
    else lines.pop();
    if(lines.some(row=>row.some(s=>/[\t\r\n]/.test(s))))return toast("セル内のタブ・改行を取り除いてください。","WARNING");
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
  }),btn("全削除",()=>fill(""))),el("div","scroll sqlTargetSheet",table));
  table.dataset.hint="Excelの2列をCtrl+Vで貼り付けます。行は自動追加されます。オブジェクト名は完全一致です。";
  return {root,table,value,fill}
}
function sqlGrid(rows,titleText,other,tone,only,header=false,base=[]){
  const data=rows||[],columnsList=[...new Set([...base,...[...data,...(other||[])].flatMap(v=>Object.keys(v))])];
  const visible=data.map((r,i)=>({r,i})).filter(({r,i})=>!only||columnsList.some(k=>r[k]!==other?.[i]?.[k]));
  const grid=columns(columnsList,visible,({r,i})=>columnsList.map(k=>
    el("span",other&&r[k]!==other[i]?.[k]?tone:"",String(r[k]??""))));
  const range=sqlRange(grid.querySelector("table"),{headers:columnsList,length:()=>visible.length,header,
    read:(i,j)=>visible[i].r[columnsList[j]]});
  const copy=()=>call("clipboard",{text:range.text()});
  return stack(row(title(titleText),space(),btn("コピー",copy)),rows==null?muted("未取得"):visible.length?grid:muted("該当なし"))
}
function sqlPair(before,after,left,right,only=false,header=false,align=true,base=[]){
  if(align&&before&&after){
    const key=base[0]||Object.keys(before[0]||after[0]||{})[0];
    if(key){
      const [a,b]=[before,after].map(rows=>new Map(rows.map(r=>[r[key],r])));
      const keys=[...new Set([...a.keys(),...b.keys()])];
      if(a.size===before.length&&b.size===after.length){
        before=keys.map(k=>a.get(k)||{});after=keys.map(k=>b.get(k)||{})
      }
    }
  }
  const pair=adjustable(sqlGrid(before,left,after,"minus",only,header,base),sqlGrid(after,right,before,"plus",only,header,base),.5);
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
  const changed=check("差分・エラーのみ"),detail=stack(),counts=new Map();
  for(const r of records.items)counts.set(r.diff,(counts.get(r.diff)||0)+1);
  const count=muted("全 "+records.items.length+" 件　"+[...counts].map(([s,n])=>s+" "+n).join("　"));
  const body=el("tbody"),table=el("table","sqlPreviewList",el("thead","",el("tr","",
    ...["オブジェクト","種類","状態"].map(s=>el("th","",s)))),body);
  let ticket=0,selected;
  async function show(tr){
    selected=tr.item;
    for(const row of body.rows)row.classList.toggle("active",row===tr);
    const item=selected,id=++ticket,d=item.data,modified=item.before!==item.after;
    const total=d?d.added+d.removed+d.changed:0;
    const tab=tabs("データ差分（"+total+" 行"+(d?.truncated?"超":"")+"）",modified?"定義（変更）":"定義");
    tab.firstChild.children[1].hidden=!d;
    if(d){
      const values=side=>d.details.map(pair=>pair[side]?Object.fromEntries(d.columns.map((k,j)=>[k,pair[side][j]])):{});
      const sizes="追加 "+d.added+"　削除 "+d.removed+"　変更 "+d.changed;
      const keys=d.keys?.length?"主キー  "+d.keys.join("、"):"共通の主キーなし。全列で照合し、変更は削除と追加で表示します。";
      const label=(s,n)=>s+(d.truncated||n==null?"":"  "+n.toLocaleString()+" 行");
      tab.panels[0].append(title(d.truncated?"差分が"+total+"行を超えたため、比較を打ち切りました。先頭"+total+"行のみ表示します。":sizes),
        muted((d.truncated?"表示分　"+sizes+"　／　":"")+keys),
        sqlPair(values(0),values(1),label("移行先",d.destination),label("移行元",d.source),false,false,false))
    }
    tab.show(d&&(total||!modified)?0:1);
    detail.replaceChildren(title(item.name),muted([item.dst+" ← "+item.src,...(item.warnings||[]),item.error].filter(Boolean).join("\n")),tab);
    if(item.error&&!item.before&&!item.after){tab.panels[1].append(muted("定義を取得できませんでした。"));return}
    const rows=await call("sqlDiff",{before:item.before,after:item.after});
    if(id===ticket)tab.panels[1].append(muted("変更前  移行先　／　変更後  移行元"),diffTable(rows,"定義.sql"))
  }
  function fill(){
    body.replaceChildren();detail.replaceChildren();ticket++;
    for(const r of records.items){
      if(changed.box.checked&&r.diff==="同一")continue;
      const kind=el("span","sqlKind",r.kind||"?");kind.dataset.kind=r.kind;
      const tr=el("tr","",el("td","",kind,r.name),el("td","",r.kind),el("td","",r.diff));
      tr.dataset.hint="移行元  "+r.src+"\n移行先  "+r.dst;tr.item=r;tr.dataset.state=r.diff;tr.tabIndex=0;
      tr.onclick=()=>show(tr).catch(fail);
      tr.onkeydown=e=>{
        const next=e.key==="ArrowUp"?tr.previousSibling:e.key==="ArrowDown"?tr.nextSibling:e.key==="Enter"?tr:null;
        if(next){e.preventDefault();next.focus();next.click()}
      };
      body.append(tr)
    }
    ([...body.rows].find(tr=>tr.item===selected)||body.firstChild)?.click()
  }
  changed.box.onchange=fill;fill();return stack(row(changed,count),adjustable(el("div","scroll",table),detail,.3))
}
function sqlAudit(records,principal,base){
  const only=check("指定ロールのみ表示",true);let roles=principal.toLowerCase().split(",").map(s=>s.trim()).filter(Boolean);
  const detail=stack(),list=el("div","list"),query=input("絞り込み");
  let index=0;
  const subset=rows=>only.box.checked?rows?.filter(v=>roles.includes(String(v.ロール名).toLowerCase())):rows;
  function show(i){
    index=i;
    for(const node of list.children)node.classList.toggle("active",node.dataset.row===String(i));
    const r=records.result[i],readOnly=r.判定==="確認済み";
    const label=r.判定==="ROLLBACK"?"変更後（試行・未反映）":readOnly?"変更後（読み取りのみ）":"変更後";
    const pair=sqlPair(subset(r.変更前),subset(r.変更後),r.変更前==null?"変更前（未取得）":"変更前",!readOnly&&r.変更後==null?label+"（未取得）":label,false,true,true,base);
    if(readOnly){pair.lastChild.inert=true;pair.lastChild.classList.add("sqlReadOnly")}
    detail.replaceChildren(title(r.名前),muted(r.詳細),pair)
  }
  function fill(){
    list.replaceChildren();
    const normalized=rows=>JSON.stringify([...(subset(rows)||[])].sort((a,b)=>String(a.ロール名).localeCompare(b.ロール名)));
    records.result.forEach((r,i)=>{
      const state=["確認済み","エラー","中止"].includes(r.判定)?r.判定:r.変更後==null||normalized(r.変更前)===normalized(r.変更後)?"差分なし":"差分あり";
      const text=r.名前;
      if(!text.toLowerCase().includes(query.value.toLowerCase()))return;
      const glyph=el("span","sqlStatus",icon(r.判定==="エラー"?"xmark":r.判定==="中止"?"minus":"check"));
      glyph.dataset.status=r.判定;
      const item=btn(row(glyph,text),()=>show(i),"ghost");
      item.setAttribute("aria-label",[r.名前,r.判定,state].join(" "));
      item.dataset.hint=[r.名前,r.判定,state,r.詳細].filter(Boolean).join("\n");item.dataset.row=i;
      list.append(item)
    });
    const b=list.querySelector('[data-row="'+index+'"]')||list.firstChild;
    if(b)show(Number(b.dataset.row));else detail.replaceChildren(muted("該当なし"))
  }
  only.box.onchange=query.oninput=fill;fill();
  const root=stack(row(only,btn("監査記録をコピー",()=>call("clipboard",{text:records.audit}))),
    adjustable(stack(query,list),detail,.24));
  root.setRoles=value=>{roles=value.toLowerCase().split(",").map(s=>s.trim()).filter(Boolean);fill()};
  return root
}
function sqlCode(name,text){
  const lines=text.split("\n"),rows=lines.map((s,i)=>["同一",i+1,i+1,s]);
  const language=languageSelect(["自動",...init.languages]),root=stack();
  const detach=btn("別窓で表示",()=>call("detach",{syncId:"sql"+(++seq),title:name,rows,changes:false,dark:body.classList.contains("dark")}));
  let tokens=[],hit,generation=0;
  const bar=row(language,space(),ib("copy","コピー",()=>call("clipboard",{text})),detach);
  function render(){
    const grid=columns(["行","内容"],rows,([,line,,value])=>{
      const cell=el("span"),spans=[];
      if(hit?.line===line){
        const start=Array.from(value.slice(0,hit.column)).length;
        spans.push([start,start+Array.from(value.slice(hit.column,hit.column+hit.length)).length])
      }
      officePaint(cell,value,tokens[line-1],[],[],spans);
      return [line,cell]
    });
    grid.classList.add("sqlCode");root.replaceChildren(bar,grid);
    if(hit&&root.isConnected)grid.reveal(hit.line-1)
  }
  async function color(){
    const turn=++generation;
    const data=await call("syntax",{name,rows,language:language.selectedIndex?language.value:""});
    if(turn!==generation)return;
    language.dataset.hint=data.language;tokens=data.spans;render()
  }
  root.highlight=match=>{hit=match;render()};
  language.onchange=()=>color().catch(fail);
  render();language.onchange();return root
}
async function sqlBrowse(records,slot,compare,metadata={}){
  const statuses=await call("sql",{action:"statuses",slot});
  const order=select(["名前（昇順）","名前（降順）","更新が新しい順","更新が古い順","サイズが大きい順","サイズが小さい順"]);
  const labels=metadata.kinds||{};
  const info=r=>r.基準.種類==="?"&&r.比較対象?r.比較対象:r.基準;
  const kinds=[...new Set(records.map(v=>info(v).種類))].sort();
  const choices=kinds.map(k=>check(labels[k]||k||"取得不可"));
  const {menu,button:types}=sqlChecks(choices,"絞り込み");
  menu.prepend(btn("すべて",()=>{choices.forEach(c=>c.box.checked=false);fill();menu.hidePopover()},"ghost"));
  choices.forEach(c=>c.box.onchange=fill);
  const size=v=>new TextEncoder().encode(v.ファイル["スクリプト.sql"]||"").length;
  const filter=input("オブジェクト・本文を横断検索"),all=check("すべてのファイルを表示",!compare),count=muted("");
  const scope=select(["名前と本文","名前","本文"]);
  const caseMatch=check("大小文字"),word=check("単語"),wild=check("ワイルドカード",true),details=el("details","",el("summary","","検索条件"),row(scope,caseMatch,word,wild));
  const tree=el("div","sqlTree"),display=stack();let current=0,ticket=0,buttons=[],moveWithin=()=>false;
  let asJson=false,differences=prefs.表の差分のみ;
  function fill(){
    const query=filter.value.trim().replace(/[.+^${()|[\]\\]/g,"\\$&");
    const pattern=wild.box.checked?query.replace(/\*+/g,".*").replaceAll("?","."):query.replace(/[?*]/g,"\\$&");
    const token="[\\p{L}\\p{N}_]",match=new RegExp(word.box.checked?"(?<!"+token+")"+pattern+"(?!"+token+")":pattern,caseMatch.box.checked?"u":"iu");
    const selected=buttons[current]?.file,enabled=kinds.filter((k,i)=>choices[i].box.checked);
    types.textContent=enabled.length?"絞り込み（"+enabled.length+"）":"絞り込み";
    tree.replaceChildren();buttons=[];ticket++;
    const key=v=>order.selectedIndex<2?v.名前:order.selectedIndex<4?v.変更日時||"":size(v);
    const sorted=records.map((r,i)=>({i,v:info(r),k:key(info(r))})).sort((a,b)=>
      (typeof a.k==="number"?a.k-b.k:String(a.k).localeCompare(String(b.k),"ja"))*([1,2,4].includes(order.selectedIndex)?-1:1));
    for(const {i,v} of sorted){
      if(enabled.length&&!enabled.includes(v.種類))continue;
      const r=records[i],node=el("details"),kind=el("span","sqlKind",v.種類||"?");
      kind.dataset.kind=v.種類;
      const summary=el("summary","",kind,compare?r.入力:v.名前);
      summary.dataset.hint=[labels[v.種類]||v.種類,v.名前,"変更日時  "+(v.変更日時||""),size(v).toLocaleString()+" B"].join("\n");
      summary.oncontextmenu=e=>sqlCopyMenu(e,"フォルダ名をコピー",compare?r.入力:v.名前);
      node.open=true;node.append(summary);
      for(const [name,state] of Object.entries(statuses[i])){
        const a=r.基準.ファイル[name],b=r.比較対象?.ファイル[name];
        if(!all.box.checked&&state==="同じ")continue;
        const text=x=>typeof x==="object"?JSON.stringify(x,null,2):x??"";
        const found=query&&scope.selectedIndex!==1&&[text(a),text(b)].find(value=>match.test(value));
        if(query&&!found&&(scope.selectedIndex===2||!match.test(r.入力+" "+name)))continue;
        const button=btn(name,async()=>{
          const id=++ticket;buttons[current]?.classList.remove("active");current=buttons.indexOf(button);button.classList.add("active");
          const body=stack(),isTable=Array.isArray(a)||Array.isArray(b),format=select(isTable?["テーブル","JSON"]:["コード"]);
          if(isTable)format.selectedIndex=Number(asJson);
          const changes=check("差分のみ",differences),excerpt=el("div","sqlHit");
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
          let position=button.reverseSearch?hits.length-1:0,diff,source;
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
              source?.highlight(h)
            }
          }
          moveWithin=step=>{
            if(id!==ticket||position+step<0||position+step>=hits.length)return false;
            position+=step;showHit();return true
          };
          async function paint(){
            const table=isTable&&!format.selectedIndex;changes.hidden=!table||!compare;
            if(table){
              const base=name==="テーブル定義.json"?metadata.columns:metadata.rights;
              body.replaceChildren(compare?sqlPair(a||[],b||[],"基準  "+r.基準.名前,"比較対象  "+r.比較対象.名前,changes.box.checked,false,true,base):sqlGrid(a,v.名前,null,null,false,false,base));
              if(name.includes("権限"))body.append(muted("〇 付与　× 未付与　- 対象外　｜　オブジェクトに明示された権限を表示"));
              showHit();return
            }
            if(compare){
              const lines=await call("sql",{slot,action:"displayRows",index:i,file:name});
              if(id!==ticket||isTable&&!format.selectedIndex)return;
              diff=diffTable(lines,name,null,{next:()=>{if(buttons.length<2||id!==ticket)return false;moveFile(1);return true}});body.replaceChildren(diff);await diff.ready
            }else{source=sqlCode(name,text(a));body.replaceChildren(source)}
            if(id===ticket)showHit()
          }
          changes.box.onchange=format.onchange=()=>{asJson=!!format.selectedIndex;differences=changes.box.checked;paint().catch(fail)};
          display.replaceChildren(row(title(name),space(),isTable&&format,changes),muted([r.基準.名前,r.比較対象?.名前].filter(Boolean).join(" ↔ ")),body);
          excerpt.hidden=true;display.insertBefore(excerpt,body);
          await paint()
        },"ghost");
        button.file=i+"/"+name;button.dataset.hint=name+"  "+state;button.dataset.state=state;button.oncontextmenu=e=>sqlCopyMenu(e,"ファイル名をコピー",name);buttons.push(button);node.append(button)
      }
      if(node.childElementCount>1)tree.append(node)
    }
    count.textContent="オブジェクト（"+tree.childElementCount+"） / 出力ファイル（"+buttons.length+"）";
    count.dataset.hint="絞り込み前　オブジェクト（"+records.length+"） / 出力ファイル（"+statuses.reduce((n,s)=>n+Object.keys(s).length,0)+"）";
    if(buttons.length)(buttons.find(b=>b.file===selected)||buttons[0]).click();
    else display.replaceChildren(muted(compare&&!all.box.checked?"差分はありません。":"表示するファイルがありません。"))
  }
  scope.onchange=order.onchange=all.box.onchange=filter.oninput=caseMatch.box.onchange=word.box.onchange=wild.box.onchange=fill;
  const moveFile=step=>{
    const b=buttons[(current+step+buttons.length)%buttons.length];
    b.reverseSearch=step<0;b.parentElement.open=true;b.click();b.scrollIntoView({block:"nearest"})
  };
  const next=step=>{if(buttons.length&&!moveWithin(step))moveFile(step)};
  filter.onkeydown=e=>{if(e.key==="Enter")next(e.shiftKey?-1:1)};
  const search=stack(row(filter,btn("前へ",()=>next(-1)),btn("次へ",()=>next(1)),ib("xmark","検索を閉じる",close)),details);
  const toggle=ib("magnifying-glass",compare?"比較内を検索 (Ctrl+F)":"検索 (Ctrl+F)",open);
  function open(){search.hidden=false;filter.focus();filter.select()}
  function close(){search.hidden=true;filter.value="";fill();toggle.focus()}
  search.hidden=true;all.hidden=!compare;
  search.onkeydown=e=>{if(e.key==="Escape"){e.stopPropagation();close()}};
  const root=stack(row(order,types,menu,all,space(),count,toggle),search,adjustable(tree,display,.28));
  root.openSearch=open;fill();
  root.classList.add("sqlBrowser");return root
}

let sqlSlot=0;
function serverColor(color,production){
  return color||(production?"#ff2438":"#25f565")
}
function sqlCopyMenu(e,label,text,{server=false}={}){
  e.preventDefault();
  hideHint();
  const action=btn(row(icon("copy"),label),()=>{
    popup.hidePopover();return call("clipboard",{text})
  },"ghost");
  const popup=el("div","sqlChecks sqlCopyMenu",action);
  if(server){
    action.disabled=!text;
    popup.append(el("hr"),btn(row(icon("gear"),"SQL設定を開く"),()=>{
      popup.hidePopover();return openSettings("sql")
    },"ghost"))
  }
  popup.popover="auto";
  popup.ontoggle=()=>{if(!popup.matches(":popover-open"))popup.remove()};
  (topDialog()||body).append(popup);popup.showPopover();
  popup.style.left=Math.max(4,Math.min(e.clientX,innerWidth-popup.offsetWidth-4))+"px";
  popup.style.top=Math.max(4,Math.min(e.clientY,innerHeight-popup.offsetHeight-4))+"px";
  popup.querySelector("button:enabled").focus({preventScroll:true})
}
function serverOptions(node,servers,compact=false){
  const rich=CSS.supports("appearance","base-select");
  node.classList.add("sqlServer");
  setHint(node,"",{follow:()=>prefs.SQL接続先ヒント追従});
  node.replaceChildren();
  if(rich){
    const face=el("button","ghost",el("selectedcontent"));
    face.type="button";node.append(face)
  }
  for(const s of servers){
    const option=new Option(compact?s.name:s.name+" ("+s.address+")",s.key);
    setHint(option,[s.prod&&"本番",s.address,s.auth+" 認証"].filter(Boolean));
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
  node.oncontextmenu=e=>{
    const index=e.target.closest("option")?.index??node.selectedIndex;
    const address=servers[index]?.address;
    sqlCopyMenu(e,"サーバーアドレスをコピーする",address,{server:true})
  };
  node.onpointerdown=hideHint;
  node.onblur=hideHint
}
function sqlChecks(rights,label){
  const menu=el("div","sqlChecks",...rights);
  menu.popover="auto";
  const summary=btn(label,()=>{
    const r=summary.getBoundingClientRect();
    menu.style.width=Math.max(220,r.width)+"px";
    if(!rights.length)return;
    menu.showPopover();
    menu.style.left=Math.max(4,Math.min(r.left,innerWidth-menu.offsetWidth-4))+"px";
    menu.style.top=(r.bottom+menu.offsetHeight<innerHeight?r.bottom:Math.max(4,r.top-menu.offsetHeight))+"px";
    (rights.find(x=>x.box.checked)||rights[0]).box.focus({preventScroll:true})
  });
  summary.classList.add("sqlChoice");summary.disabled=!rights.length;
  summary.setAttribute("aria-haspopup","true");
  menu.ontoggle=e=>summary.setAttribute("aria-expanded",e.newState==="open");
  menu.onkeydown=e=>{
    const i=rights.findIndex(x=>x.box===e.target);
    if(e.key==="Enter"||e.key==="Escape"){menu.hidePopover();summary.focus()}
    else if(["ArrowUp","ArrowDown"].includes(e.key))rights[(i+(e.key==="ArrowUp"?-1:1)+rights.length)%rights.length].box.focus();
    else return;
    e.preventDefault();e.stopPropagation()
  };
  return {menu,button:summary}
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
    return group
  }
  const src=select([]),dst=select([]),left=environment("開発"),right=environment("UAT");
  const dry=check("dry-run",true),user=input("ロール名（複数はカンマ区切り）"),verb=select(["GRANT","DENY","REVOKE"]);
  const rights=["自動","SELECT","EXECUTE","INSERT","UPDATE","DELETE","VIEW DEFINITION"].map((s,i)=>check(s,i===0));
  const {menu,button:summary}=sqlChecks(rights,"自動");
  summary.setAttribute("aria-label","権限");
  function summarize(){
    const values=rights.filter(x=>x.box.checked).map(x=>x.textContent);
    summary.textContent=values.join(", ")||"選択してください";summary.dataset.hint=summary.textContent
  }
  rights.forEach((x,i)=>x.box.onchange=()=>{
    if(i&&x.box.checked)rights[0].box.checked=false;
    else if(!i&&x.box.checked)rights.slice(1).forEach(v=>v.box.checked=false);
    summarize()
  });
  const extract=check("定義抽出",true),apply=check("定義反映"),swap=check("データ入替"),mode=select(init.modes);
  const backup=check("BK作成",true),bkMode=select(["SQL Server上に出力","フォルダに出力"]);
  const dir=input("ログ・バックアップの保存先",prefs.保存先),out=stack(),area=input("DB.スキーマ.オブジェクトを1行に1件入力","",true);
  const count=muted("0 件"),targets=migration?sqlTargets():null;
  const read=pathCard(compare?"保存した結果を読み込む":"過去に抽出した結果を読み込む",false,
    compare?"SQL比較HTMLまたは比較結果フォルダ":"SQL定義HTMLまたは抽出結果フォルダ");
  read.classList.add("sqlLoad");
  read.box.placeholder+="を入力またはドロップ";
  const browse=async mode=>{
    const path=await call("pick",{mode,folder:prefs.保存先});
    if(path)read.box.value=path
  };
  read.firstChild.replaceChildren(read.firstChild.firstChild,space(),btn("フォルダを追加…",()=>browse("folder")),btn("HTMLを追加…",()=>browse("html")));
  const request=(action,data={})=>call("sql",{slot,action,...data});
  const root=stack(),setup=stack(),warnings=[el("span","sqlWarning"),el("span","sqlWarning")],controls=el("fieldset","sqlControls");
  const label={snapshot:"取得",compare:"比較実行",permissions:"権限を設定",migrate:"実行"}[action];
  const start=primary(label,()=>perform(grant?"grant":action)),back=btn("結果に戻る",()=>showResult(true));
  src.setAttribute("aria-label",compare?"基準":migration?"移行元":"接続先");
  dst.setAttribute("aria-label",compare?"比較対象":"移行先");
  let schemas=[],metadata;
  const fieldLabel=s=>el("span","sqlLabel",s);
  const serverRow=row(fieldLabel(migration?"移行元":compare?"基準":"接続先"),src,warnings[0],compare&&space(),compare&&left);
  const second=row(fieldLabel(compare?"比較対象":"移行先"),dst,warnings[1],compare&&space(),compare&&right);
  const toolbar=row(),resultLabel=title("結果"),report=stack(resultLabel);
  const log=btn("ログ出力",saveLog);
  let logSource="",servers=[],roles=[],prior=-1,revision=0,dismissUndo,audit=[],dirty=false,auditView,hasResult=false,readiness;
  log.disabled=true;mode.disabled=true;
  left.dataset.hint=right.dataset.hint="環境プレフィックス　開発_ / UAT_ / 本番は接頭辞なし";
  root.classList.add("sqlForm");back.hidden=true;
  function syncSelection(){
    const a=servers[src.selectedIndex],b=servers[dst.selectedIndex];
    for(const [node,server] of [[src,a],[dst,b]]){
      node.dataset.hint=node.selectedOptions[0]?.dataset.hint||"";
      node.dataset.production=!!server?.prod
    }
    [a,b].forEach((server,i)=>{
      warnings[i].hidden=!!server&&!server.prod;
      warnings[i].textContent=server?"本番サーバー":"接続先を選択してください。";
      warnings[i].dataset.hint=server?.address||""
    });
    start.disabled=!a||((migration||compare)&&!b)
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
    const useDefault=user.value===roles.join(", ");
    roles=data.roles;schemas=data.schemas;metadata=data;
    if(useDefault){user.value=roles.join(", ");auditView?.setRoles(user.value)}
    const prefix=schemas[0]||"DB.スキーマ";
    area.placeholder=prefix+".銘柄マスタ\n"+prefix+".株数取得";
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
    if(migration){report.replaceChildren(resultLabel);resultLabel.textContent="結果"}
    if(!grant){out.replaceChildren();showResult(false);hasResult=false;back.hidden=true}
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
    revision++;
    count.textContent=names().length+" 件";
    clearPreview()
  }
  const names=()=>[...new Set(area.value.split("\n").map(s=>s.trim()).filter(Boolean))];
  area.rows=6;area.className="mono sqlObjects";area.oninput=countLines;
  area.setAttribute("aria-label","SQLオブジェクト");
  area.dataset.hint="1行に1件入力します。ExcelのDB、スキーマ、オブジェクト名の3列も貼り付けられます。";
  area.onpaste=e=>{
    const text=e.clipboardData.getData("text/plain");
    if(!text.includes("\t"))return;
    e.preventDefault();area.setRangeText(text.split(/\r\n?|\n/).map(v=>v.split("\t").length===3?v.replaceAll("\t","."):v).join("\n"),area.selectionStart,area.selectionEnd,"end");countLines()
  };
  let choosing=false;
  user.readOnly=true;user.setAttribute("aria-label","ロール名");
  user.onclick=rolesDialog;
  user.onfocus=()=>{if(user.matches(":focus-visible"))rolesDialog()};
  function rolesDialog(){
    if(choosing)return;
    choosing=true;
    const keys=user.value.split(",").map(s=>s.trim()).filter(Boolean);
    const includes=(list,s)=>list.some(v=>v.toLowerCase()===s.toLowerCase());
    const choices=roles.map(s=>check(s,includes(keys,s))),free=input("ロール名（カンマ区切り）",user.value);
    const names=()=>free.value.split(",").map(s=>s.trim()).filter(Boolean);
    free.setAttribute("aria-label","権限ロールの自由入力");
    const {menu,button}=sqlChecks(choices,"");
    const checked=()=>choices.filter(x=>x.box.checked).map(x=>x.textContent);
    const update=()=>button.textContent=checked().join(", ")||"選択してください";
    free.oninput=()=>{const selected=names();choices.forEach(c=>c.box.checked=includes(selected,c.textContent));update()};
    choices.forEach(c=>c.box.onchange=()=>{
      free.value=[...checked(),...names().filter(s=>!includes(roles,s))].join(", ");update()
    });
    update();
    const apply=()=>{user.value=[...new Set(names())].join(", ");auditView?.setRoles(user.value);dlg.close()};
    const dlg=modal("権限ロールを選択",stack("権限ロール候補（複数選択）",button,menu,"自由入力（カンマ区切り）",free),[btn("キャンセル",()=>dlg.close()),primary("適用",apply)]);
    dlg.classList.add("sqlRoles");dlg.addEventListener("close",()=>choosing=false);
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
      const paths=area.value;
      const schema=isSchema?free.value.trim()||choice.value:"";
      const environment=isSchema?"入力どおり":radios.find(r=>r.box.checked).box.value;
      const value=await request("rewrite",{schema,environment,paths,migration:false});
      if(!dlg.open)return;
      dlg.close();
      if(value===paths)return toast("変更する名前がありません。");
      area.value=value;countLines();
      const applied=revision;
      dismissUndo?.remove(true);dismissUndo=toast("オブジェクト名を一括変更しました。",false,[["元に戻す",()=>{
        if(revision!==applied)return toast("編集後のため元に戻せません。","WARNING");
        area.value=paths;countLines()
      }]],10000)
    });
    const dlg=modal(titleText,content,[btn("キャンセル",()=>dlg.close()),apply]);
    dlg.classList.add("sqlBulk");
    officeKey(isSchema?[choice,free]:radios.map(r=>r.box),()=>apply.click());
    (isSchema?choice:radios[0].box).focus()
  }
  const bulk=row(muted("DB.スキーマ.オブジェクトを1行に1件入力"),space(),btn("DB.スキーマ切替",()=>bulkDialog(true)),btn("環境切替",()=>bulkDialog(false)));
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
    out.hidden=!on;back.hidden=on||!hasResult||(!compare&&!migration)
  }
  async function clear(){
    if(dirty&&!await confirmAction("クリア","未保存のログがあります。保存せずにクリアしますか？"))return;
    dismissUndo?.remove(true);area.value=read.box.value="";user.value=roles.join(", ");auditView=null;countLines();
    resultLabel.textContent="結果";report.replaceChildren(resultLabel);
    verb.selectedIndex=mode.selectedIndex=bkMode.selectedIndex=0;
    rights.forEach((x,i)=>x.box.checked=!i);summarize();targets?.fill("");
    extract.box.checked=backup.box.checked=true;bkMode.disabled=swap.box.checked=apply.box.checked=false;mode.disabled=true;
    if(compare){src.selectedIndex=Math.max(0,servers.findIndex(s=>!s.prod));syncSelection()}
    else selectDefaults();
    trial();audit=[];dirty=false;log.disabled=true;hasResult=false;
    out.replaceChildren();showResult(false);root.closest(".tabpanel")?.scrollTo(0,0);await request("clear")
  }
  if(migration){
    targets.table.onedit=clearPreview;
    toolbar.append(btn("Excel読込",async()=>{
      const file=await call("pick",{mode:"excel",folder:prefs.保存先});if(file)targets.fill(await request("excel",{file}))
    }),btn("Excel出力",()=>saveAs("excelSave",{paths:targets.value()})),
      btn("ひな形出力",()=>saveAs("template",{})));
    mode.dataset.hint="重複スキップとUPSERTには主キーが必要です。全件入替は移行先の全行を削除します。";
    bkMode.dataset.hint="SQL Server上に出力すると変更前の対象を別名で保存します。フォルダ出力では定義SQLとデータを保存します。";
    dry.dataset.hint="定義反映・データ入替をロールバックします。採番・外部処理・ファイルは元に戻りません。"
  }
  const entry=card(!grant&&!migration&&title(compare?"SQL Serverのオブジェクトを比較":"SQL Serverから取得"),
    serverRow,(compare||migration)&&second,grant&&row(fieldLabel("ロール名"),user),!migration&&bulk,
    migration?targets.root:area,!migration&&count);
  entry.classList.add("sqlEntry",action);
  if(!compare){
    toolbar.append(space());
    if(migration||grant)toolbar.append(log);
    toolbar.append(btn("クリア",clear));setup.append(toolbar)
  }
  if(grant){
    setup.append(row(verb,withHelp(summary,"チェックで複数選択できます。「自動」は単独で選択します。\n\n● 自動：プロシージャ・スカラー関数\nEXECUTE\n\n● 自動：テーブル値関数\nSELECT / EXECUTE\n\n● 自動：テーブル・ビュー\nSELECT / INSERT / UPDATE / VIEW DEFINITION\n\nサーバーが対応しない権限はエラーとして通知し、対象オブジェクトの変更を取り消します。"),menu,space(),btn("現在の権限を確認",()=>perform("permissions")),start),end(dry));
    ctrlEnter(user,()=>start.click())
  }
  if(migration)entry.append(row(withHelp(extract,"移行元の定義をSQLファイルに保存します。テーブルのレコードは含みません。"),
    withHelp(apply,"移行先に定義を反映します。既存のテーブルの構造は変更しません。"),
    withHelp(swap,"選んだ方式で移行元のテーブルからデータを転送します。確認画面の表示上限は転送に影響しません。"),
    withHelp(mode,mode.dataset.hint+" 追記は新しい行を追加し、UPSERTは同じ主キーの行を更新します。")),
    row(withHelp(backup,"dry-runオフ時に移行先の全対象を変更前にバックアップします。失敗した対象は変更しません。"),withHelp(bkMode,bkMode.dataset.hint),space(),withHelp(dry,dry.dataset.hint)));
  if(!grant)entry.append(end(back,compare&&btn("クリア",clear),migration&&btn("対象の確認",()=>perform("preview")),start));
  ctrlEnter(migration?targets.table:area,()=>start.click());
  const meter=el("progress"),progressLabel=muted(""),progress=row(progressLabel,space(),meter);
  progress.hidden=true;progress.classList.add("sqlProgress");
  setup.append(entry);controls.append(progress,setup,out);if(migration)controls.append(report);root.append(controls);
  async function showObjects(records){
    if(!records.length){toast("結果はありません。");return}
    const browser=await sqlBrowse(records,slot,compare,metadata);
    async function save(html,drop){
      const name=html?await request("htmlName"):"";
      return officeExport(html?"HTML出力":"全ファイル出力",d=>request(html?"html":"save",d),{html,asFile:html,name,drop})
    }
    out.replaceChildren(end(btn("設定画面へ戻る",()=>showResult(false)),primary(compare?"再比較":"再取得",()=>perform(action))),
      end(outputButton("全ファイル出力",drop=>save(false,drop)),outputButton("HTML出力",drop=>save(true,drop),true)),browser);
    hasResult=true;showResult(true)
  }
  async function perform(kind){
    await readiness;
    if(active)return;
    const a=servers[src.selectedIndex],b=servers[dst.selectedIndex];
    if(!a||((migration||compare)&&!b))throw Error("接続先を選択してください。");
    const d={src:src.selectedIndex,dst:dst.selectedIndex,sourceKey:a.key,targetKey:migration||compare?b.key:a.key,
      paths:migration?targets.value():names().join("\n"),left:compare?left.value:"入力どおり",right:right.value,principal:user.value,
      verb:verb.value,rights:rights.filter(v=>v.box.checked).map(v=>v.textContent),dry:dry.box.checked,output:dir.value,
      extract:extract.box.checked,apply:apply.box.checked,swap:swap.box.checked,mode:mode.value,backup:backup.box.checked,backupMode:bkMode.value};
    if(!d.paths.trim())return toast(migration?"移行対象を入力してください。":"オブジェクト名を入力してください。","WARNING");
    if(kind==="grant"&&!d.principal.trim())return toast("オブジェクト名と権限の付与先を入力してください。","WARNING");
    if(kind==="grant"&&!d.rights.length)return toast("権限を1つ以上選択してください。","WARNING");
    if(kind==="migrate"&&!d.extract&&!d.apply&&!d.swap)return toast("操作を選んでください。","WARNING");
    if(["grant","migrate"].includes(kind)){
      const server=grant?a:b;
      if(migration&&d.swap&&(a.auth!=="Windows"||b.auth!=="Windows"))throw Error("データ入替には両側でWindows認証を使用してください。");
      if(migration&&!d.dry&&!d.backup&&!await noBackup())return;
      if(migration){d.output=await call("pick",{mode:"folder",folder:dir.value});if(!d.output)return;dir.value=d.output}
      const text=server.name+" / "+server.address+(server.prod?"（本番）":"")+"\n"+(grant?d.verb+" "+d.rights.join(", ")+" → "+d.principal:
        "移行元 "+a.address+"\n"+[d.extract&&"定義抽出",d.apply&&"定義反映",d.swap&&d.mode,d.backup&&"BK "+d.backupMode].filter(Boolean).join(" / "))+"\n"+d.paths;
      if((server.prod||!d.dry)&&!await confirmAction(d.dry?"本番での試行":(server.prod?"本番への反映":"変更の確認"),
        text,!d.dry&&server.prod?server.address:"",d.dry?"本番サーバーで試行します。変更はロールバックされます。":server.prod?"実行先のサーバー名":"dry-runはオフです。変更は実際に確定されます。"))return;
      if(!d.dry)d.confirm=server.prod?server.address:server.name
    }
    controls.disabled=true;
    try{
      await run("SQL処理",async()=>{
        if(migration)clearPreview();
        dismissUndo?.remove(true);
        progress.hidden=false;meter.removeAttribute("value");
        progressLabel.textContent=compare?"比較中…":"処理中…";
        job.onProgress=message=>{
          const match=/^(\d+)\s+(\d+)\s*(.*)$/.exec(message);
          if(!match)return;
          meter.max=Number(match[2])||1;meter.value=Number(match[1]);meter.dataset.hint=match[3];
          progressLabel.textContent=(compare?"比較中  ":"")+match[1]+" / "+match[2]+"  "+match[3].slice(0,26)
        };
        const time=recordTime();
        const record=(status,n)=>t&&kind==="snapshot"&&prefs.履歴を保存&&call("history",{page:"sql",record:{
          time,mode:"定義取得",
          status,count:String(n),options:{paths:d.paths,connection:a.key}}});
        let records;
        try{records=await request(kind,d)}
        catch(err){await record(err.cancelled||/中止|キャンセル|cancel/i.test(err.message)?"中止":"失敗",0);throw err}
        if(records?.result?.large){
          const [n,limit]=records.result.large;
          if(!await confirmAction("大容量テーブル",limit.toLocaleString()+" 行を超えるテーブルが "+n+" 件あります。処理を続けますか？"))return toast("移行を中止しました。","WARNING");
          records=await request(kind,{...d,large:true})
        }
        if(kind==="snapshot"||kind==="compare"){
          const failures=records.filter(r=>r.基準.ファイル["取得エラー.txt"]||r.比較対象?.ファイル["取得エラー.txt"]).length;
          await showObjects(records);
          await record(failures===records.length?"失敗":failures?"一部成功":"成功",records.length);
          return toast((compare?"比較":"取得")+(failures===records.length?"失敗":"完了")+" "+records.length+"件"+(failures?"（エラー "+failures+"件）":""),failures?"WARNING":"INFO")
        }
        if(kind==="preview"){
          if(!records.ok)return toast(records.error,"WARNING");
          audit.push([recordTime()+"　対象の確認",...records.items.map(r=>r.name+"　"+r.diff)].join("\n"));log.disabled=false;dirty=true;
          out.replaceChildren(end(btn("入力に戻る",()=>showResult(false)),btn("再確認",()=>perform("preview"))),sqlPreview(records))
        }else{
          const summary=records.result?.summary;
          const caption=summary?"移行"+(summary.cancelled?"中止":"完了")+"　成功 "+summary.ok+"・失敗 "+summary.error+"・スキップ "+summary.skip:
            grant?"権限"+(kind==="permissions"?"確認":"設定")+(records.result.length?"完了":"失敗")+"　"+records.result.length+" 件（エラー "+records.result.filter(v=>v.判定==="エラー").length+" 件）"+(kind==="grant"&&d.dry?"　dry-run・未反映":""):"実行結果";
          logSource=grant?names()[0]:a.name;
          audit.push(records.audit||[caption,...records.log].join("\n"));dirty=true;log.disabled=false;
          if(migration){
            resultLabel.textContent=caption;
            report.replaceChildren(resultLabel,summary?columns(["移行先","操作","結果"],summary.results):viewer(records.result),viewer(records.log.join("\n")));
            report.scrollIntoView({block:"nearest"});return toast(caption,summary?.error||summary?.cancelled?"WARNING":"INFO")
          }
          toast(caption,!records.result.length||records.result.some(r=>["エラー","中止"].includes(r.判定))?"WARNING":"INFO");
          auditView=sqlAudit(records,d.principal,metadata.rights);
          out.replaceChildren(title(caption),auditView,el("details","",el("summary","","実行記録"),viewer(records.log.join("\n"))))
        }
        hasResult=true;showResult(true);out.scrollIntoView({block:"nearest"});
      })
    }finally{controls.disabled=false;progress.hidden=true}
  }
  if(t&&action==="snapshot")historyPanel("sql",t.panels[3],async(o,execute)=>{
    await readiness;const index=servers.findIndex(v=>v.key===o.connection);
    if(index<0)return toast("履歴の接続先が見つかりません。設定を確認してください。");
    t.show(0);await clear();area.value=o.paths;countLines();src.selectedIndex=index;syncSelection();if(execute)await perform("snapshot")
  });
  if(!grant&&!migration){
    const load=primary("読み込む",async()=>{
      if(!read.box.value.trim())return toast("SQL結果フォルダまたはHTMLを指定してください。","WARNING");
      const records=await request("load",{file:read.box.value,compare});
      area.value=records.map(r=>r.入力).join("\n");countLines();await showObjects(records)
    });
    read.append(end(load));ctrlEnter(read.box,()=>load.click());
    setup.append(read)
  }
  root.shareServer=form=>{src.value=form.src.value;syncSelection()};
  root.share=form=>{area.value=form.area.value;countLines();root.shareServer(form)};
  root.area=area;root.src=src;root.resetServers=selectDefaults;
  root.leave=()=>{
    dismissUndo?.remove(true);trial();clearPreview()
  };
  syncSelection();readiness=refresh().catch(fail);
  window.addEventListener("preferences",e=>{
    if(dir.value===e.detail.保存先)dir.value=prefs.保存先;
    readiness=refresh().catch(fail)
  });
  return root
}
