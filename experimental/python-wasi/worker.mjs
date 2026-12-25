import {runGuest,validInput} from './guest.mjs';
let used=false;
self.onmessage=async({data})=>{
 if(used||self.origin!=='null'||!validInput(data?.input)||typeof data.id!=='string'||Object.keys(data).length!==3)return;
 used=true;const id=data.id;
 try{
   const result=await runGuest(data.archive,data.input,()=>self.postMessage({kind:'ready',id}));
   self.postMessage({kind:'result',id,result});
 }catch{self.postMessage({kind:'failure',id})}
};
