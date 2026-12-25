"""Synthetic trace-and-replay probe only: no user input or I/O."""
import sys
import json

source = """def accumulate(n):
    values = []
    alias = values
    total = 0
    for i in range(n):
        values.append(i)
        total += i
    return total

def binary_search(values, key):
    lo, hi = 0, len(values) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if values[mid] == key:
            return mid
        if values[mid] < key:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1

def factorial(n):
    if n <= 1:
        return 1
    return n * factorial(n - 1)

def recovered():
    try:
        raise ValueError("synthetic")
    except ValueError:
        return "handled"

print(accumulate(4), binary_search([1, 3, 5, 7], 7), factorial(4), recovered())
"""
events = []
have_locals = None
truncated = False
def tracer(frame, event, arg):
    global have_locals, truncated
    if frame.f_code.co_filename != "trace_demo.py":
        return tracer
    if len(events) >= 128:
        truncated = True
        return tracer
    info = [event, getattr(frame.f_code, "co_name", "?"), frame.f_lineno]
    available = hasattr(frame, "f_locals")
    have_locals = available if have_locals is None else have_locals and available
    if available:
        seen = {}
        counter = [0]
        def snapshot(v, depth=0):
            t = type(v)
            if t is str:
                return v[:100]
            if t is int or t is float or t is bool or t is type(None):
                return v
            if (t is not list and t is not dict) or depth >= 2 or counter[0] >= 16:
                return "<opaque>"
            number = seen.get(id(v))
            if number is not None:
                return {"ref": number}
            number = len(seen)+1
            seen[id(v)] = number
            counter[0] += 1
            if t is list:
                return {"id": number, "items": [snapshot(x, depth+1) for x in v[:8]]}
            items = {}
            for k in v:
                if len(items) >= 8:
                    break
                if type(k) is str:
                    items[k[:50]] = snapshot(v[k], depth+1)
            return {"id": number, "items": items}
        local = {}
        for name,value in frame.f_locals.items():
            if len(local) >= 12:
                break
            if not name.startswith("_") and any(type(value) is t for t in (int,float,str,bool,list,dict,type(None))):
                local[name] = snapshot(value)
        info.append(local)
    events.append(info)
    return tracer

if not hasattr(sys, "settrace"):
    print("TRACE_UNAVAILABLE")
else:
    try:
        sys.settrace(tracer)
        exec(compile(source, "trace_demo.py", "exec"), {"__name__": "__main__"})
    finally:
        sys.settrace(None)
    print("TRACE_JSON " + json.dumps({"locals": have_locals, "truncated": truncated, "events": events}))
