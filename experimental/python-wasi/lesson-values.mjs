// Narrow experimental value recording contract, only for this exact authored
// fixture. Shared by the guest, frame, parent validation and the replay UI.
export const LESSON_SOURCE='total = 0\nfor value in range(1, n + 1):\n    total += value\nprint(total)';
export const LESSON_VALUES_MODE='lesson-values-v1';
export const LESSON_VALUES_LIMIT=32;
export const TRACE_BYTES_LIMIT=1024;

const plainArray=(value,len)=>Array.isArray(value)&&value.length===len&&Object.keys(value).length===len&&
 Array.from({length:len},(_,i)=>Object.hasOwn(value,i)).every(Boolean);
const integer=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
const nullable=(value,min,max)=>value===null||integer(value,min,max);

// Fixed positions: [line, n, total, value]. Null means not available before
// this line. The trace is descriptive data, never trusted grading evidence.
export function validLessonValues(events,n){
 if(!integer(n,0,100)||!Array.isArray(events)||events.length>LESSON_VALUES_LIMIT||
    !plainArray(events,events.length))return false;
 let bytes=4; // opening/closing array, newline, one-digit truncation flag
 for(const event of events){
  if(!plainArray(event,4))return false;
  const [line,initial,total,value]=event;
  if(!integer(line,1,4)||initial!==n||!integer(initial,0,100)||
    !nullable(total,0,n*(n+1)/2)||!nullable(value,1,n))return false;
  // Only primitives have reached this point. Canonical compact JSON size;
  // the raw fd5 stream is separately capped before decoding.
  bytes+=6+event.reduce((count,x)=>count+(x===null?4:String(x).length),0);
 }
 return bytes<=TRACE_BYTES_LIMIT;
}

// At the guest boundary, reject invalid UTF-8, packet framing, malformed
// tuples, an incomplete prefix with the wrong size, or over-budget bytes.
export function parseLessonValuesTrace(bytes,n){
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>TRACE_BYTES_LIMIT)throw Error('Invalid lesson value trace bytes');
 const [body,flag,...extra]=new TextDecoder('utf-8',{fatal:true}).decode(bytes).split('\n');
 if(extra.length||!['0','1'].includes(flag))throw Error('Invalid lesson value trace framing');
 const events=JSON.parse(body);
 if(!validLessonValues(events,n)||!events.length||(flag==='1'&&events.length!==LESSON_VALUES_LIMIT))
  throw Error('Invalid lesson value trace events');
 return {events,truncated:flag==='1'};
}
