# Will our queue recover after an outage?

The queue starts empty. Producers keep sending at a steady rate while the worker is down; after it restarts, its processing rate stays constant. This estimates recovery, not production capacity.

```calc
input arrivals = 100 in 1..500
input capacity = 150 in 0..1000
input outage = 10 in 1..60
backlog = arrivals * outage * 60
spare = capacity - arrivals
minutes = backlog / max(spare, 1) / 60
```

- Incoming messages/sec: :slider[Incoming messages per second]{input=arrivals step=1}
- Processing capacity after restart (messages/sec): :slider[Processing capacity]{input=capacity step=10}
- Outage duration (minutes): :slider[Outage duration in minutes]{input=outage step=1}

When the worker restarts, **:value[backlog]{format=int} messages** are waiting.

$$
\begin{aligned}
B &= \lambda \cdot t \cdot 60 \text{ s/min} \\
     &= {{arrivals}} \text{ messages/s} \times {{outage}} \text{ min} \times 60 \text{ s/min} \\
     &= {{backlog | int}} \text{ messages} \\
\Delta &= \mu - \lambda \\
     &= {{capacity}} \text{ messages/s} - {{arrivals}} \text{ messages/s} \\
     &= {{spare | int}} \text{ messages/s}
\end{aligned}
$$

:::when[spare > 0 and minutes < 1]
The queue drains in about **:value[minutes * 60]{format=fixed:2} seconds after restart**.
:::

:::when[spare > 0 and minutes >= 1]
The queue drains in about **:value[minutes]{format=fixed:1} minutes after restart**.
:::

:::when[spare > 0]
Only the spare capacity reduces the backlog; the rest handles new arrivals.

$$
\begin{aligned}
T &= \frac{B}{\Delta} \\
     &= \frac{ {{backlog | int}} \text{ messages} }{ {{spare | int}} \text{ messages/s} } \\
     &\approx {{minutes * 60 | fixed:2}} \text{ s} \\
     &\approx {{minutes | fixed:3}} \text{ min}
\end{aligned}
$$
:::

:::when[spare == 0]
The worker keeps up with new messages, but **the backlog never shrinks**.
:::

:::when[spare < 0]
The backlog **keeps growing** by :value[arrivals - capacity]{format=int} messages/sec after restart.
:::

Try reducing processing capacity from 150 to 110 messages/sec: the spare capacity falls from 50 to 10 and recovery rises from 20 to 100 minutes. At 100 messages/sec, the recovery-time equation disappears.
