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
parallelThroughput = concurrency / latencySeconds
throughput = min(parallelThroughput, rateLimit)
seconds = requestsNeeded / throughput
minutes = seconds / 60
```

**Concurrent requests:** :slider[Concurrent requests]{input=concurrency step=1}

- Records: :edit[Records]{input=records step=1 format=int}
- Records/page: :edit[Records per page]{input=pageSize step=1 format=int}
- Latency (ms/request): :edit[Latency in milliseconds]{input=latencyMs step=1 format=int}
- Rate limit (requests/sec): :edit[Rate limit]{input=rateLimit step=1 format=int}

**Estimated time: :value[minutes]{format=fixed:1} minutes** for :value[requestsNeeded]{format=int} requests at :value[throughput]{format=fixed:1} requests/sec.

$$
\begin{aligned}
R 
  &= \left\lceil \frac{ {{records | int}} \text{ records} }{ {{pageSize | int}} \text{ records/page} } \right\rceil \text{ × 1 request/page} \\
  &= {{requestsNeeded | int}} \text{ requests}
\end{aligned}
$$

$$
\begin{aligned}
R
  &= \left\lceil \frac{ {{records | int}}\,\text{records} }{ {{pageSize | int}}\,\text{records/page} } \right\rceil
     \times \frac{1\,\text{request}}{1\,\text{page}} \\
  &= {{requestsNeeded | int}}\,\text{requests}
\end{aligned}
$$

$$
\begin{aligned}
q 
  &= \min\left(\frac{ {{concurrency | int}} \text{ requests} }{ {{latencySeconds}} \text{ s} }, {{rateLimit}} \text{ request/s} \right) \\
  &= {{throughput}} \text{ requests/s}
\end{aligned}
$$

$$
\begin{aligned}
T 
  &= \frac{ {{requestsNeeded | int}} \text{ requests} }{ {{throughput}} \text{ requests/s} } \\
  &= {{seconds | fixed:0}} \text{ s} \\
  &= {{minutes | fixed:1}} \text{ min}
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

This steady-state estimate assumes independent, parallelizable requests with constant latency. It ignores startup, retries and backoff.
