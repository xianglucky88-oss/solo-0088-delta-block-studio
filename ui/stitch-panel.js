import { byId } from './dom.js';
import { notice } from './notice.js';
import { openBlocks } from '../domain/open-blocks.js';
import { createStitchEditor } from '../domain/stitch.js';

const MAX_STITCH_BYTES=32_000_000;

function element(tag, properties={}, ...children) {
  const node=document.createElement(tag);
  for (const [key,value] of Object.entries(properties)) {
    if (key==='class') node.className=value;
    else if (key==='text') node.textContent=value;
    else if (key.startsWith('on') && typeof value==='function') node.addEventListener(key.slice(2).toLowerCase(),value);
    else if (key.includes('-')) node.setAttribute(key,String(value));
    else node[key]=value;
  }
  for (const child of children) {
    if (child==null) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// 剪接台：管理片段草稿与“最近一份可用成品”。生成成功才把成品交给主界面；
// 采样率不一致或区间非法时只提示，主界面仍保留上一份可试听/导出的剪接结果。
export function attachStitchPanel({ onDeliverable }={}) {
  const editor=createStitchEditor();
  let rows=[];
  const list=byId('stitch-list');
  const status=byId('stitch-status');
  const cuts=byId('stitch-cuts');
  const fileInput=byId('stitch-files');

  function setStatus(message,failed=false) {
    status.textContent=message;
    status.dataset.failed=String(failed);
    if (message) notice(message,failed);
  }

  function renderList() {
    list.replaceChildren();
    if (rows.length===0) {
      list.append(element('p',{ class:'stitch-empty', text:'尚未添加音块文件。添加后为每个文件选择样帧区间，区间按列表顺序拼接。' }));
      return;
    }
    const table=element('table',{ class:'stitch-table' });
    table.append(
      element('thead',{},element('tr',{},
        element('th',{ text:'顺序' }),
        element('th',{ text:'来源音块' }),
        element('th',{ text:'采样率 / 总帧' }),
        element('th',{ text:'起始帧' }),
        element('th',{ text:'结束帧（不含）' }),
        element('th',{ text:'操作' }),
      )),
    );
    const tbody=element('tbody');
    rows.forEach((row,index)=>{
      const beginInput=element('input',{
        type:'number', min:0, max:row.file.frames-1, value:row.begin,
        'aria-label':`第 ${index+1} 段起始帧`,
        onInput:()=>{ row.begin=beginInput.valueAsNumber; },
      });
      const endInput=element('input',{
        type:'number', min:1, max:row.file.frames, value:row.end,
        'aria-label':`第 ${index+1} 段结束帧`,
        onInput:()=>{ row.end=endInput.valueAsNumber; },
      });
      const remove=element('button',{ type:'button', class:'row-remove', text:'移除',
        onClick:()=>{ rows.splice(index,1); renderList(); setStatus(`已移除第 ${index+1} 段；已生成的成品不受影响。`); } });
      tbody.append(element('tr',{},
        element('td',{ class:'row-index', text:String(index+1) }),
        element('td',{ class:'row-name', text:row.name }),
        element('td',{ class:'row-meta', text:`${row.file.rate} Hz · ${row.file.frames} 帧 · 块长 ${row.file.blockFrames}` }),
        element('td',{},beginInput),
        element('td',{},endInput),
        element('td',{},remove),
      ));
    });
    table.append(tbody);
    list.append(table);
  }

  function locateAround(at,frames,radius=32) {
    const first=byId('first'), after=byId('after');
    first.value=String(Math.max(0,at-radius));
    after.value=String(Math.min(frames,at+radius));
    byId('seek').click();
  }

  function renderCuts(plan) {
    cuts.replaceChildren();
    if (plan.junctions.length===0) {
      cuts.append(element('p',{ class:'stitch-empty', text:'单片段没有片间接点；可用左侧试听区间定位该片段的切口。' }));
      return;
    }
    cuts.append(element('span',{ class:'cut-label', text:'剪接点定位：' }));
    plan.junctions.forEach(junction=>{
      cuts.append(element('button',{
        type:'button', class:'cut-btn',
        text:`第 ${junction.piece+1}/${junction.piece+2} 段接点 @帧 ${junction.at}（前后 32 帧）`,
        onClick:()=>locateAround(junction.at,plan.frames),
      }));
    });
  }

  fileInput.onchange=()=>{
    const picked=Array.from(fileInput.files ?? []);
    fileInput.value='';
    if (picked.length===0) return;
    (async()=>{
      let added=0;
      for (const file of picked) {
        if (file.size>MAX_STITCH_BYTES) throw new Error(`「${file.name}」超过 32 MB，未加入剪接列表。`);
        const buffer=await file.arrayBuffer();
        const opened=openBlocks(buffer);
        rows.push({ id:`${Date.now()}-${Math.random().toString(36).slice(2)}`, name:file.name, file:opened, begin:0, end:opened.frames });
        added++;
      }
      renderList();
      setStatus(`已加入 ${added} 个音块文件，共 ${rows.length} 段；确认各段区间与采样率后生成成品。`);
    })().catch(error=>setStatus(error.message,true));
  };

  byId('stitch-build').onclick=()=>{
    try {
      const specs=rows.map(row=>({ file:row.file, begin:row.begin, end:row.end, name:row.name }));
      const result=editor.apply(specs);
      renderCuts(result.plan);
      setStatus(`成品 ${result.plan.frames} 帧 · ${result.plan.rate} Hz · ${result.plan.blocks.length} 个独立块：完整保留旧块 ${result.plan.preservedBlocks} 个、重编码边块 ${result.plan.edgeBlocks} 个。主视图已载入成品，可试听、定位或下载 DAB/WAV。`);
      onDeliverable?.({ source:null, file:result.file }, `剪接成品 · ${rows.length} 段`);
    } catch (error) {
      // 关键：失败时不调用 onDeliverable，主界面仍展示上一份可用剪接结果。
      setStatus(error.message,true);
    }
  };

  byId('stitch-clear').onclick=()=>{
    rows=[];
    editor.reset();
    cuts.replaceChildren();
    renderList();
    setStatus('已清空剪接片段草稿；当前已载入的成品仍可试听与导出。');
  };

  renderList();
  return { editor, getRows:()=>rows };
}
