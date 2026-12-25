import { renderActive } from '@vchernoy/remark-active';
import './style.css';
document.querySelector('#result').innerHTML=renderActive('An ordinary document.').html;
