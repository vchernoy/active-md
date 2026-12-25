import { renderActive } from '@vchernoy/remark-active';
import { renderHighlighted } from './renderer.mjs';
import './style.css';
const source=document.querySelector('#source'), button=document.querySelector('#render');
const result=document.querySelector('#result'),status=document.querySelector('#status');
async function run() {
  button.disabled=true;
  const markdown=source.value;
  try {
    const response=await renderHighlighted(markdown);
    result.innerHTML=response.html; // actual ActiveMD sanitizer + fixed, validated HAST-only spans
    status.textContent=JSON.stringify(response.stats);
  } finally { button.disabled=false; }
}
button.addEventListener('click',run);
result.innerHTML=renderActive(source.value).html;
// Across the disposable test page only; not a production API.
window.research={renderHighlighted,renderActive};
