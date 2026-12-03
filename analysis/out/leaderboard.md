|    | Agent                 | Type     |   Runs |   Mean days |   SE | 95% CI     |   Median |   Min | Survived 365   | Top cause of death   |   Invalid replies | Cost (USD)   |
|---:|:----------------------|:---------|-------:|------------:|-----:|:-----------|---------:|------:|:---------------|:---------------------|------------------:|:-------------|
|  1 | Oracle (lookahead)    | baseline |      5 |       277.8 | 37.4 | [211, 344] |      262 |   198 | 2/5            | starvation           |                 0 | $0.00        |
|  2 | Expert heuristic      | baseline |      5 |       239.4 | 52.1 | [149, 329] |      187 |   130 | 2/5            | starvation           |                 0 | $0.00        |
|  3 | gpt-oss-120b          | llm      |      5 |       144.2 | 15.9 | [119, 177] |      137 |   106 | 0/5            | starvation           |                 0 | $0.10        |
|  4 | Muse Ember            | llm      |      5 |       118.4 | 11.3 | [99, 137]  |      103 |    98 | 0/5            | starvation           |                 0 | $0.22        |
|  5 | MiniMax M3.1 Flash    | llm      |      5 |       117.8 |  7.5 | [107, 131] |      115 |    99 | 0/5            | starvation           |                 0 | $0.17        |
|  6 | Qwen3.8 27B           | llm      |      5 |       117.6 |  9.5 | [102, 135] |      117 |    95 | 0/5            | hypothermia          |                 3 | $0.95        |
|  7 | GPT-6 Luna            | llm      |      5 |       111   |  9.7 | [96, 130]  |       99 |    93 | 0/5            | starvation           |                 0 | $0.12        |
|  8 | Gemma 4 31B           | llm      |      5 |       109.2 | 11.1 | [90, 128]  |      109 |    77 | 0/5            | starvation           |                 0 | $0.29        |
|  9 | MiMo V2.6 Pro         | llm      |      5 |       108.8 |  8.4 | [92, 120]  |      118 |    77 | 0/5            | starvation           |                 2 | $0.40        |
| 10 | Claude Haiku 5.5      | llm      |      5 |       106.6 |  6.7 | [95, 118]  |      108 |    87 | 0/5            | hypothermia          |                 0 | $0.20        |
| 11 | Gemini 3.1 Flash-Lite | llm      |      5 |       104   | 22.5 | [81, 149]  |       81 |    80 | 0/5            | starvation           |                 0 | $0.31        |
| 12 | DeepSeek V4.1 Flash   | llm      |      5 |       103.2 |  6.5 | [92, 114]  |      104 |    84 | 0/5            | starvation           |                 3 | $0.53        |
| 13 | Qwen3.8 Flash         | llm      |      5 |       102.8 |  6.8 | [91, 114]  |      102 |    81 | 0/5            | starvation           |                 1 | $0.42        |
| 14 | Mistral Large         | llm      |      5 |       102   |  8.2 | [89, 117]  |       97 |    81 | 0/5            | starvation           |                 0 | $0.41        |
| 15 | GLM-5.3               | llm      |      5 |       101.4 | 10.3 | [84, 119]  |       96 |    78 | 0/5            | starvation           |                 0 | $0.47        |
| 16 | Llama 4 Maverick      | llm      |      5 |       101   |  6.1 | [91, 111]  |      102 |    83 | 0/5            | starvation           |                 0 | $0.18        |
| 17 | Random                | baseline |      5 |        70.6 | 11.5 | [49, 89]   |       73 |    30 | 0/5            | starvation           |                 0 | $0.00        |