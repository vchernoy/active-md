// Deliberately busy but finite synthetic task; host must terminate before it completes.
self.onmessage=({data})=>{
  const end=performance.now()+2000;
  while (performance.now()<end) { /* no side effects */ }
  self.postMessage({id:data.id,segments:[[null,data.source]]});
};
