const encodeB64 = bytes => {
  let s = "";
  for (let i=0; i<bytes.length; i+=8192) s += String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(s);
};
const decode = value => Uint8Array.from(atob(value), c=>c.charCodeAt(0));
function put(fs,path,bytes) {
  const parent=path.slice(0,path.lastIndexOf("/"));
  if (parent) { try { fs.mkdirTree(parent); } catch {} }
  fs.writeFile(path,bytes);
}
const quote = v => JSON.stringify(v);
const tracePython = "\"\"\"Synthetic trace-and-replay probe only: no user input or I/O.\"\"\"\nimport sys\nimport json\n\nsource = \"\"\"def accumulate(n):\n    values = []\n    alias = values\n    total = 0\n    for i in range(n):\n        values.append(i)\n        total += i\n    return total\n\ndef binary_search(values, key):\n    lo, hi = 0, len(values) - 1\n    while lo <= hi:\n        mid = (lo + hi) // 2\n        if values[mid] == key:\n            return mid\n        if values[mid] < key:\n            lo = mid + 1\n        else:\n            hi = mid - 1\n    return -1\n\ndef factorial(n):\n    if n <= 1:\n        return 1\n    return n * factorial(n - 1)\n\ndef recovered():\n    try:\n        raise ValueError(\"synthetic\")\n    except ValueError:\n        return \"handled\"\n\nprint(accumulate(4), binary_search([1, 3, 5, 7], 7), factorial(4), recovered())\n\"\"\"\nevents = []\nhave_locals = None\ntruncated = False\ndef tracer(frame, event, arg):\n    global have_locals, truncated\n    if frame.f_code.co_filename != \"trace_demo.py\":\n        return tracer\n    if len(events) >= 128:\n        truncated = True\n        return tracer\n    info = [event, getattr(frame.f_code, \"co_name\", \"?\"), frame.f_lineno]\n    available = hasattr(frame, \"f_locals\")\n    have_locals = available if have_locals is None else have_locals and available\n    if available:\n        seen = {}\n        counter = [0]\n        def snapshot(v, depth=0):\n            t = type(v)\n            if t is str:\n                return v[:100]\n            if t is int or t is float or t is bool or t is type(None):\n                return v\n            if (t is not list and t is not dict) or depth >= 2 or counter[0] >= 16:\n                return \"<opaque>\"\n            number = seen.get(id(v))\n            if number is not None:\n                return {\"ref\": number}\n            number = len(seen)+1\n            seen[id(v)] = number\n            counter[0] += 1\n            if t is list:\n                return {\"id\": number, \"items\": [snapshot(x, depth+1) for x in v[:8]]}\n            items = {}\n            for k in v:\n                if len(items) >= 8:\n                    break\n                if type(k) is str:\n                    items[k[:50]] = snapshot(v[k], depth+1)\n            return {\"id\": number, \"items\": items}\n        local = {}\n        for name,value in frame.f_locals.items():\n            if len(local) >= 12:\n                break\n            if not name.startswith(\"_\") and any(type(value) is t for t in (int,float,str,bool,list,dict,type(None))):\n                local[name] = snapshot(value)\n        info.append(local)\n    events.append(info)\n    return tracer\n\nif not hasattr(sys, \"settrace\"):\n    print(\"TRACE_UNAVAILABLE\")\nelse:\n    try:\n        sys.settrace(tracer)\n        exec(compile(source, \"trace_demo.py\", \"exec\"), {\"__name__\": \"__main__\"})\n    finally:\n        sys.settrace(None)\n    print(\"TRACE_JSON \" + json.dumps({\"locals\": have_locals, \"truncated\": truncated, \"events\": events}))\n";
self.onmessage = async ({data}) => {
  const {runtime,task,caseData,corpus,programs}=data;
  let stdout=[],stderr=[],rt,init=0,begin=performance.now();
  const push=(arr,s)=>{ if(arr.reduce((n,t)=>n+new TextEncoder().encode(t).length,0)+new TextEncoder().encode(String(s)).length>65536) throw Error("output limit"); arr.push(String(s));};
  try {
    if (runtime==="pyodide") {
      const {loadPyodide}=await import("/py/pyodide.mjs");
      rt=await loadPyodide({indexURL:new URL("/py/",self.location).href,stdout:s=>push(stdout,s+"\n"),stderr:s=>push(stderr,s+"\n")});
    } else {
      const {loadMicroPython}=await import("/mp/micropython.mjs");
      const url=new URL(runtime==="microtrace"?"/mp/micropython-settrace.wasm":"/mp/micropython.wasm",self.location).href;
      rt=await loadMicroPython({url,heapsize:1048576,stdout:s=>push(stdout,s+"\n"),stderr:s=>push(stderr,s+"\n")});
    }
    init=performance.now()-begin;
    let memory=()=>{try{return rt._module?.HEAPU8?.buffer?.byteLength??null}catch{return null}};
    const initialMemory=memory();
    stdout=[];stderr=[];
    postMessage({phase:"ready",init,memory:initialMemory});
    begin=performance.now();let result={};
    if (data.loadWheels && runtime==="pyodide" && task!=="packages") {
      const wheels = data.loadWheels;
      try { await rt.loadPackage(wheels.map(p=>new URL("/py/"+p,self.location).href)); }
      catch(e){result.packageLoadError=String(e).slice(-400);}
      stdout=[];stderr=[];
    }
    if(task==="packages") {
      for(const pkg of data.packages??[]) {
        try { await rt.loadPackage(new URL("/py/"+pkg,self.location).href); printPackage(pkg,true); }
        catch(e){ printPackage(pkg,false,String(e).slice(-200)); }
      }
      function printPackage(pkg,ok,error){ (result.packages??=[]).push({pkg,ok,error}); }
      rt.runPython("import PIL, cryptography, openpyxl\nprint(PIL.__version__, cryptography.__version__, openpyxl.__version__)");
    } else if(task==="info") {
      rt.runPython("import sys\nprint(sys.version)\nprint(sys.platform)\nprint('settrace', hasattr(sys, 'settrace'))\ntry:\n import js\n print('js', hasattr(js,'fetch'), hasattr(js,'document'), hasattr(js,'localStorage'))\nexcept ImportError:\n print('js absent')");
    } else if(task==="compile") {
      let statuses=[];
      for(const p of programs){
        try { rt.runPython("compile("+quote(p.code)+","+quote("example-"+p.number+".py")+",'exec')");statuses.push({number:p.number,ok:true}) }
        catch(e){statuses.push({number:p.number,ok:false,error:String(e).slice(-220)})}
      }
      result.compile=statuses;
    } else if(task==="case") {
      const fs=rt.FS;
      try{fs.mkdirTree("/practice")}catch{}
      for(const [p,value] of Object.entries(caseData.files??{}))put(fs,"/practice/"+p,decode(value));
      fs.chdir("/practice");
      rt.runPython("import sys\n"+(runtime==="pyodide"?"sys.argv="+quote(["example.py",...caseData.argv])+"\n":"")+"__fixture_input_iter=iter("+quote(caseData.inputs)+")\ndef input(prompt=''):\n return next(__fixture_input_iter)\n");
      stdout=[];stderr=[];
      rt.runPython(caseData.code);
      let files={};
      for(const p of Object.keys(caseData.after??{})){
        try { files[p]=encodeB64(fs.readFile("/practice/"+p)); }catch{files[p]=null}
      }
      result.files=files;
    } else if(task==="smoke") {
      const fs=rt.FS;
      for(const [p,s] of Object.entries(corpus))put(fs,"/corpus/"+p,new TextEncoder().encode(s));
      rt.runPython("import sys, unittest, io, json, datetime\nfrom unittest.mock import patch\nsys.path.insert(0,'/corpus/tools')\nimport test_examples as t");
      if(data.deterministicClock) rt.runPython("orig=t.SmokeTests.test_17_screenshots_mock\nclass FixedDatetime(datetime.datetime):\n count=0\n @classmethod\n def now(cls,tz=None):\n  cls.count+=1\n  return cls(2026,1,1,0,0,cls.count)\ndef deterministic(self):\n with patch('datetime.datetime',FixedDatetime): orig(self)\nt.SmokeTests.test_17_screenshots_mock=deterministic");
      rt.runPython("stream=io.StringIO()\nresult=unittest.TextTestRunner(stream=stream,verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(t.SmokeTests))\nprint(stream.getvalue())\nprint('EXECUTED_JSON',json.dumps(sorted(t.EXECUTED)))\nprint('SUMMARY_JSON',json.dumps({'run':result.testsRun,'failures':[str(x[0]) for x in result.failures],'errors':[str(x[0]) for x in result.errors],'skip':[str(x[0]) for x in result.skipped]}))");
    } else if(task==="importProbe") {
      const results=[];
      for(const p of programs) {
        const mods=[];
        for(const name of p.imports) {
          try { rt.runPython("__import__("+quote(name)+")"); mods.push([name,true]); }
          catch(e){mods.push([name,false,String(e).split("\n").find(t=>t.includes("ImportError")||t.includes("ModuleNotFoundError"))?.slice(0,200)??String(e).slice(-180)]);}
        }
        results.push({number:p.number,modules:mods});
      }
      result.imports=results;
    } else if(task==="warm") {
      const ms=[];
      for(let i=0;i<30;i++){let t=performance.now(); rt.runPython("total=sum(range(1000))"); ms.push(performance.now()-t);}
      result.samples=ms;
    } else if(task==="bound") {
      if (!Number.isInteger(data.n) || data.n<0 || data.n>8) throw Error("invalid bounded integer input");
      rt.globals.set("lesson_n",data.n);
      rt.runPython("print(sum(range(lesson_n)))");
    } else if(task==="memory") {
      rt.runPython("b=bytearray(2 * 1024 * 1024)\nprint(len(b))");
    } else if(task==="trace") {
      rt.runPython(data.traceCode ?? tracePython);
    } else if(task==="bridge") {
      await rt.runPythonAsync("import js\ntry:\n await js.fetch('https://blocked.invalid/wasm-test')\n print('UNEXPECTED network response')\nexcept Exception as e:\n print('network blocked', type(e).__name__)\ntry:\n open('/outside-fixture-demo.txt').read()\n print('UNEXPECTED file')\nexcept OSError as e:\n print('outside virtual fixture missing')");
    } else if(task==="outputLimit") {
      rt.runPython("print('x' * 70000)");
    } else if(task==="loop") {
      rt.runPython("while True: pass");
    } else if(task==="fresh") {
      rt.runPython("print('fresh', 'saved_probe' in globals())\nsaved_probe=1\nopen('/probe.txt','w').write('probe')");
    } else if(task==="freshCheck") {
      rt.runPython("import os\nprint('fresh', 'saved_probe' in globals(), 'probe.txt' in os.listdir('/'))");
    }
    postMessage({phase:"result",ok:true,init,elapsed:performance.now()-begin,memory:memory(),out:stdout.join(""),err:stderr.join(""),...result});
  } catch(e) {
    postMessage({phase:"result",ok:false,init,elapsed:performance.now()-begin,out:stdout.join(""),err:stderr.join(""),error:String(e).slice(-900)});
  }
};
