import { createProcessor, renderActive } from '@vchernoy/remark-active';
import { VFile } from 'vfile';
import { LIMITS, size, validSegments } from './limits.mjs';

// Deliberately isolated proof: no production renderer or host API changes.
function workerFactory() {
  return new Worker(new URL('./highlight-worker.mjs', import.meta.url), {type:'module'});
}
function walk(root, visit) {
  const pending = [root];
  while (pending.length) {
    const n = pending.pop();
    visit(n);
    if (Array.isArray(n.children)) for (let i=n.children.length-1;i>=0;i--) pending.push(n.children[i]);
  }
}
const offsetKey = n => n.position?.start?.offset !== undefined && n.position?.end?.offset !== undefined
  ? n.position.start.offset + ':' + n.position.end.offset : '';
function request(worker, id, source, timeout) {
  return new Promise(resolve => {
    let timer;
    const finish = result => {
      clearTimeout(timer);
      worker.removeEventListener('message',message);
      worker.removeEventListener('error',fail);
      worker.removeEventListener('messageerror',fail);
      resolve(result);
    };
    const message = e => {
      if (e.data?.id !== id) return;
      finish({segments:e.data.segments});
    };
    const fail = () => finish({failed:true});
    worker.addEventListener('message',message);
    worker.addEventListener('error',fail);
    worker.addEventListener('messageerror',fail);
    timer=setTimeout(fail,timeout);
    try { worker.postMessage({id,source}); } catch { fail(); }
  });
}
export async function renderHighlighted(markdown, options={}, makeWorker=workerFactory) {
  const stats={eligible:0, highlighted:0, workers:0, fallback:0};
  const file=new VFile({value:markdown});
  const ranges=new Map();
  const processor=createProcessor(options).use(()=> async tree => {
    const candidates=[];
    let aggregate=0;
    walk(tree, node=>{
      if (node.type!=='element' || node.tagName!=='pre' || node.children?.length!==1) return;
      const code=node.children[0], key=offsetKey(code);
      if (code.type!=='element' || code.tagName!=='code' || !ranges.has(key) ||
        code.children?.length!==1 || code.children[0].type!=='text') return;
      const source=code.children[0].value;
      if (source!==ranges.get(key)) return; // only the original authored code, including renderer's newline
      const bytes=size(source);
      if (bytes===null || candidates.length>=LIMITS.blocks || aggregate+bytes>LIMITS.aggregate) return;
      aggregate+=bytes;
      candidates.push({code,source});
    });
    stats.eligible=candidates.length;
    if (!candidates.length) return;
    let worker;
    try {
      const deadline=performance.now()+LIMITS.documentMs;
      worker=makeWorker();
      stats.workers++;
      for (let i=0;i<candidates.length;i++) {
        const {code,source}=candidates[i];
        const remaining=deadline-performance.now();
        if (remaining<=0) break;
        const result=await request(worker,i+1,source,Math.min(LIMITS.perBlockMs,remaining));
        if (result.failed) break; // terminate via finally; later blocks remain plain
        if (!validSegments(result.segments,source)) continue;
        code.children=result.segments.map(([role,value])=>role===null ? {type:'text',value} :
          {type:'element',tagName:'span',properties:{className:['active-code-'+role]},children:[{type:'text',value}]});
        stats.highlighted++;
      }
    } catch { /* Worker unavailable, e.g. file:// or policy. Leave code literal. */ }
    finally {
      worker?.terminate();
      stats.fallback=stats.eligible-stats.highlighted;
    }
  });
  try {
    const mdast=processor.parse(file);
    let reservedBytes=0;
    walk(mdast,node=>{
      if (node.type==='code' && (node.lang==='python'||node.lang==='py') && !node.meta && node.value) {
        const key=offsetKey(node);
        const source=node.value+'\n', bytes=size(source);
        if (key && bytes!==null && ranges.size<LIMITS.blocks && reservedBytes+bytes<=LIMITS.aggregate) {
          ranges.set(key,source); reservedBytes+=bytes;
        }
      }
    });
    const tree=await processor.run(mdast,file);
    return {html:String(processor.stringify(tree,file)),stats};
  } catch { return {html:renderActive(markdown,options).html,stats:{...stats,highlighted:0,fallback:stats.eligible}}; }
}
