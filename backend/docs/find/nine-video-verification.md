# Find v2 verification on nine videos

The Pixel opened nine previously saved Expo Go details. Two guarded eligibility repairs restored Citizen BI-5120 and sE Electronics X1 A. Saved product totals include search suggestions. Video 6 also had a saved place. The phone did not receive new replay results.

The separate staging runs used real providers, the v2 extraction policy and bounded merchant resolution. Times exclude app and queue latency. Places are mentions before place verification. Photos count candidate rows with a catalog image or exact merchant asset. Offers are action counts before manual review and may repeat across candidates. These are diagnostic counts, not ground truth.

|Video|Saved products|Replay candidates|Place mentions|Photo rows|Exact actions|Seconds|Tokens|Gross USD|
|---|---:|---:|---:|---:|---:|---:|---:|---:|
|1 Five watches|5|5|0|0|0|17.82|5838|0.006008|
|2 Affordable watches|10|10|0|2|2|25.55|3983|0.005198|
|3 Watch reel|11|10|0|3|3|71.87|19440|0.013296|
|4 Statik cable|1|1|0|1|3|7.34|1643|0.000173|
|5 Headphones|5|4|0|1|3|13.40|11205|0.004692|
|6 Dining reel|3|10|2|1|1|51.05|14732|0.010802|
|7 Roadster|1|2|0|0|0|49.16|19528|0.012415|
|8 Creator microphones|3|7|0|0|0|46.72|15913|0.009246|
|9 Beginner microphones|6|5|0|3|3|42.33|12743|0.008421|

Initial nine replays used 105,025 recorded tokens and USD 0.070251 gross. No app wallet submissions.

Follow-up 3 took 73.25 s with 19074 tokens and USD 0.014556 gross. It returned 11 product candidate and 2 actions.

Follow-up 6 took 48.46 s with 15744 tokens and USD 0.008032 gross. It returned 1 product candidate and 0 actions.

All eleven runs total USD 0.092839 gross.

## Interpretation and limits

- The initial watch reel repeated Boderry. The follow-up still repeated it before the last reconciliation adjustment. Running the compiled adjustment against the captured name, brand, model, category and source fields reduced 11 mentions to 9 by joining the Boderry and Casio pairs. This field-only check omits region and attribute evidence. Timex and G-Shock descriptions still need independent identity evidence.
- The dining reel initially counted a recipe as an offer. Exclude it from shopping and photo success counts. The follow-up contained no dessert candidate, so a regression test checks rejection of the recipe directly.
- The first watch video, Roadster and creator microphone replays produced no verified shopping actions. The saved headphones detail still shows repeated JLab results and the older Hollyland thumbnail shows a logo. No bulk rewriting of saved cards was attempted.
- The watch reel was previously reported at about 98 seconds. Bounded concurrent merchant work retains the existing per-video request limits. Two samples cannot establish a latency guarantee or isolate the improvement from provider variance.
- The initial nine runs preceded the final merchant and alias refinements. The follow-ups preceded the final alias adjustment. No nine-video resubmission was made after deployment.

## Checks

TypeScript passed for backend and replay scripts. 449 targeted tests passed. Local staging build 497b419a646a2cd890d449cece8c16e8 passed schema and worker preflight for both versions.
