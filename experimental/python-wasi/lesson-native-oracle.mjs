// Trusted synthetic test only: compare native line events against an
// independent arithmetic expansion before using them to check the guest/UI.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {ARTIFACT} from './limits.mjs';
import {LESSON_SOURCE} from './lesson-values.mjs';

export function nativeLessonOracle(n){
 const native=process.env.NATIVE_PYTHON;
 assert.ok(native,'Set NATIVE_PYTHON to the source-built native CPython helper');
 const version=spawnSync(native,['--version'],{encoding:'utf8',timeout:5000});
 assert.equal(version.status,0);assert.equal(version.stdout.trim(),'Python '+ARTIFACT.version);
 const reference=spawnSync(native,['-c',`import contextlib,io,json,sys
source=sys.argv[1]
events=[]
def tracer(frame,event,arg):
    if frame.f_code.co_filename=='native_reference.py' and event=='line':
        events.append([frame.f_lineno]+[frame.f_locals.get(key) for key in ('n','total','value')])
    return tracer
output=io.StringIO()
sys.settrace(tracer)
try:
    with contextlib.redirect_stdout(output):
        exec(compile(source,'native_reference.py','exec'),{'n':int(sys.argv[2])})
finally:
    sys.settrace(None)
print(json.dumps({'events':events,'output':output.getvalue()}))
`,LESSON_SOURCE,String(n)],{encoding:'utf8',timeout:5000,maxBuffer:8192});
 assert.equal(reference.status,0,reference.stderr);
 const actual=JSON.parse(reference.stdout);
 assert.deepEqual(actual,arithmeticLessonOracle(n));
 return actual;
}

export function arithmeticLessonOracle(n){
 let total=0;
 const expected=[[1,n,null,null],[2,n,0,null]];
 for(let i=1;i<=n;i++){
  expected.push([3,n,total,i]);
  total+=i;
  expected.push([2,n,total,i]);
 }
 expected.push([4,n,total,n||null]);
 return {events:expected,output:String(n*(n+1)/2)+'\n'};
}
