import { createLowlight } from 'lowlight';
import python from 'highlight.js/lib/languages/python';
import { LIMITS, size, validSegments } from './limits.mjs';

const lowlight = createLowlight({ python });
const classRoles = new Map([
  ['hljs-keyword','keyword'], ['hljs-string','string'], ['hljs-comment','comment'],
  ['hljs-number','number'], ['hljs-literal','literal'], ['hljs-title','title'],
  ['hljs-built_in','builtin'], ['hljs-meta','meta'], ['hljs-operator','operator'],
]);
// Flatten nested HAST into text/role pairs, dropping other styling, never raw HTML.
function flatten(root, source) {
  if (root.type !== 'root' || !Array.isArray(root.children)) return null;
  const pending = [{node:root, role:null, depth:0}];
  const segments = [];
  let visited = 0, chars = 0;
  while (pending.length) {
    let {node, role, depth} = pending.pop();
    if (++visited > LIMITS.nodes || depth > LIMITS.depth) return null;
    if (node.type === 'text') {
      if (typeof node.value !== 'string') return null;
      chars += node.value.length;
      if (chars > source.length) return null;
      if (node.value.length) {
        const last = segments.at(-1);
        if (last && last[0] === role) last[1] += node.value;
        else segments.push([role,node.value]);
      }
      continue;
    }
    if (node.type === 'element') {
      if (node.tagName !== 'span' || !node.properties || Object.keys(node.properties).some(k=>k!=='className') ||
        !Array.isArray(node.properties.className) || node.properties.className.length > 8 ||
        node.properties.className.some(k=>typeof k!=='string' || k.length > 64)) return null;
      for (const cls of node.properties.className) if (classRoles.has(cls)) role = classRoles.get(cls);
    } else if (node.type !== 'root') return null;
    if (!Array.isArray(node.children) || node.children.length > LIMITS.nodes - visited - pending.length) return null;
    for (let i=node.children.length-1; i>=0; i--) pending.push({node:node.children[i],role,depth:depth+1});
  }
  return validSegments(segments, source) ? segments : null;
}
self.onmessage = ({data}) => {
  const { id, source } = data ?? {};
  if (!Number.isSafeInteger(id) || size(source) === null) return;
  let segments = null;
  try { segments = flatten(lowlight.highlight('python',source),source); } catch { /* plain fallback */ }
  self.postMessage({id, segments});
};
