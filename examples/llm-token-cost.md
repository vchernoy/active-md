# How much will my LLM API cost?

Would you save more by shortening prompts or replies? Start with a typical day of traffic. The rates below are illustrative. Replace them with your own prices in USD per million tokens.

```calc
input requests = 1000 in 0..10000000
input promptTokens = 2000 in 0..10000000
input replyTokens = 500 in 0..10000000
input inputRate = 2 in 0..10000
input outputRate = 10 in 0..10000
input cut = 20 in 0..100
monthlyRequests = requests * 30
inputCost = monthlyRequests * promptTokens * inputRate / 1000000
outputCost = monthlyRequests * replyTokens * outputRate / 1000000
total = inputCost + outputCost
```

Requests per day: :edit[Requests per day]{input=requests step=1 format=int}

| Tokens | Average per request | USD per million | Cost over 30 days (USD) |
|---|---|---|---|
| Input | :edit[Input tokens per request]{input=promptTokens step=1 format=int} | :edit[Input price per million tokens]{input=inputRate step=0.01} | :value[inputCost]{format=fixed:2} |
| Output | :edit[Output tokens per request]{input=replyTokens step=1 format=int} | :edit[Output price per million tokens]{input=outputRate step=0.01} | :value[outputCost]{format=fixed:2} |

**Estimated total for :value[monthlyRequests]{format=int} requests: :value[total]{format=fixed:2} USD.**

## Try a shorter prompt or reply

Reduce one token count by **:value[cut]{format=int}%** and keep the other unchanged.

:slider[Reduction in percent]{input=cut step=1}

- Shorter prompts save **:value[inputCost * cut / 100]{format=fixed:2} USD** over 30 days.
- Shorter replies save **:value[outputCost * cut / 100]{format=fixed:2} USD** over 30 days.

This estimate assumes flat rates and constant traffic. Include conversation history in the input count. It ignores cache discounts, batch pricing, tool fees and taxes.
