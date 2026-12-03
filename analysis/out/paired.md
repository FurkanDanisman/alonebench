| Higher-ranked         | Lower-ranked          |   Seeds |   Mean diff (days) |   Paired SE |   Unpaired SE | Wins/ties/losses   |
|:----------------------|:----------------------|--------:|-------------------:|------------:|--------------:|:-------------------|
| gpt-oss-120b          | Muse Ember            |       5 |               25.8 |        21   |          19.5 | 3/0/2              |
| Muse Ember            | MiniMax M3.1 Flash    |       5 |                0.6 |         7.4 |          13.6 | 3/0/2              |
| MiniMax M3.1 Flash    | Qwen3.8 27B           |       5 |                0.2 |         7.9 |          12.1 | 2/0/3              |
| Qwen3.8 27B           | GPT-6 Luna            |       5 |                6.6 |         8.2 |          13.6 | 3/0/2              |
| GPT-6 Luna            | Gemma 4 31B           |       5 |                1.8 |         5.3 |          14.7 | 3/0/2              |
| Gemma 4 31B           | MiMo V2.6 Pro         |       5 |                0.4 |         6.1 |          13.9 | 1/1/3              |
| MiMo V2.6 Pro         | Claude Haiku 5.5      |       5 |                2.2 |        14.2 |          10.7 | 3/0/2              |
| Claude Haiku 5.5      | Gemini 3.1 Flash-Lite |       5 |                2.6 |        27.7 |          23.5 | 4/0/1              |
| Gemini 3.1 Flash-Lite | DeepSeek V4.1 Flash   |       5 |                0.8 |        23.3 |          23.4 | 1/0/4              |
| DeepSeek V4.1 Flash   | Qwen3.8 Flash         |       5 |                0.4 |         7.9 |           9.4 | 3/0/2              |
| Qwen3.8 Flash         | Mistral Large         |       5 |                0.8 |         9.3 |          10.6 | 3/1/1              |
| Mistral Large         | GLM-5.3               |       5 |                0.6 |         8.2 |          13.2 | 4/0/1              |
| GLM-5.3               | Llama 4 Maverick      |       5 |                0.4 |        12.4 |          12   | 2/0/3              |
| Llama 4 Maverick      | Random                |       5 |               30.4 |        12.6 |          13   | 5/0/0              |
| Random                | Expert heuristic      |       5 |             -168.8 |        44.1 |          53.3 | 0/0/5              |
| Expert heuristic      | Oracle (lookahead)    |       5 |              -38.4 |        25   |          64.1 | 0/2/3              |