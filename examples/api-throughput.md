# How long will it take to fetch 1 million records?

Move concurrency up. When does it stop helping? Then try editing the formula.

```calc
input records = 1000000 in 1..100000000
input pageSize = 100 in 1..10000
input latencyMs = 200 in 1..5000
input rateLimit = 20 in 1..1000
input concurrency = 1 in 1..32
requestsNeeded = ceil(records / pageSize)
latencySeconds = latencyMs / 1000
parallelThroughput = concurrency * 1000 / latencyMs   // multiply first: exact when whole
throughput = min(parallelThroughput, rateLimit)
seconds = requestsNeeded / throughput
minutes = seconds / 60
limitUsed = throughput / rateLimit           // share of the rate limit in use
enough = ceil(rateLimit * latencyMs / 1000)  // concurrency that reaches the rate limit
```

**Concurrent requests:** :slider[Concurrent requests]{input=concurrency step=1}

- Records: :edit[Records]{input=records step=1000 format=int}
- Records/request: :edit[Records per request]{input=pageSize step=10 format=int}
- Latency per request (ms): :edit[Latency in milliseconds]{input=latencyMs step=10 format=int}
- Rate limit (requests/sec): :edit[Rate limit]{input=rateLimit step=1 format=int}

:::when[seconds < 60]
**Estimated time: :value[seconds]{format=fixed:1} seconds**
:::

:::when[seconds >= 60]
**Estimated time: :value[minutes]{format=fixed:1} minutes**
:::

:value[requestsNeeded]{format=int} requests at :value[throughput]{format=fixed:1} requests/sec.

::meter[Rate limit in use]{value=limitUsed low=0.5 high=0.99 optimum=1 format=percent}

At this latency, a concurrency of :value[enough]{format=int} reaches the rate limit;
yours is :value[concurrency]{format=int good="concurrency == enough" bad="concurrency > enough"}.

:::when[enough > 32]
That is more than this slider allows, so here the rate limit is never the bottleneck.
:::

$$
\begin{aligned}
R 
  &= \left\lceil \frac{ {{records | int}} \text{ records} }{ {{pageSize | int}} \text{ records/request} } \right\rceil \\
  &= {{requestsNeeded | int}} \text{ requests} \\
q 
  &= \min\left(\frac{ {{concurrency | int}} \text{ requests} }{ {{latencySeconds}} \text{ s} }, {{rateLimit}} \text{ requests/s} \right) \\
  &= {{throughput}} \text{ requests/s} \\
T 
  &= \frac{ {{requestsNeeded | int}} \text{ requests} }{ {{throughput}} \text{ requests/s} } \\
  &\approx {{seconds | fixed}} \text{ s} \\
  &\approx {{minutes | fixed:1}} \text{ min}
\end{aligned}
$$

:::when[parallelThroughput < rateLimit]
**Concurrency and latency are binding.** More concurrent requests reduce the estimated time.
:::

:::when[parallelThroughput == rateLimit]
**Both constraints match.** More concurrency will not improve the estimate unless the rate limit rises.
:::

:::when[parallelThroughput > rateLimit]
**The API rate limit is binding.** More concurrency no longer helps.
:::

Each request fetches one page. This steady-state estimate assumes independent, parallelizable requests with constant latency. It ignores startup, retries and backoff.
