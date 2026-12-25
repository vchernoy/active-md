const data=await (await fetch("replay-data.json")).json();
const $=id=>document.getElementById(id);
const code=$("source");
const lines=data.source.trimEnd().split("\n").map((line,i)=>{
 const div=document.createElement("span");div.className="line";
 const number=document.createElement("span");number.className="number";number.textContent=(i+1)+" ";
 div.append(number,document.createTextNode(line||" "));code.append(div);return div;
});
const timeline=$("timeline");timeline.max=String(data.events.length-1);
const stacks=[],active=[];
for(const e of data.events){if(e[0]==="call")active.push(e[1]);stacks.push([...active]);if(e[0]==="return")active.pop();}
let selected=0;
function show(index){
 selected=Math.max(0,Math.min(index,data.events.length-1));timeline.value=String(selected);
 const [kind,name,line,locals]=data.events[selected];
 lines.forEach((el,i)=>{el.classList.toggle("current",i===line-1);if(i===line-1)el.setAttribute("aria-current","step");else el.removeAttribute("aria-current");});
 const current=lines[line-1];if(current){code.scrollTop=Math.max(0, current.offsetTop-code.clientHeight/2);}
 $("position").textContent="Step "+(selected+1)+"/"+data.events.length+" · "+kind+" · "+name+" · line "+line;
 $("stack").replaceChildren(...stacks[selected].map(name=>{let li=document.createElement("li");li.textContent=name;return li;}));
 $("locals").textContent=JSON.stringify(locals??{},null,2);
 // This synthetic program has a single final print; no intermediate stdout.
 $("output").textContent=selected===data.events.length-1?data.finalOutput:"";
 $("prev").disabled=selected===0;$("next").disabled=selected===data.events.length-1;
}
timeline.addEventListener("input",()=>show(Number(timeline.value)));
$("prev").addEventListener("click",()=>show(selected-1));
$("next").addEventListener("click",()=>show(selected+1));$("reset").addEventListener("click",()=>show(0));
show(0);
