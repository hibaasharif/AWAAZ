# Speech-to-text on FLEURS dev (2 utterances per language, 2026-12-16 11:23)

Model facebook/mms-1b-all@3d33597edb on CPU. FLEURS (google/fleurs @ 70bb2e84b9, CC-BY-4.0) is read Wikipedia speech, not shop commands.

| Language | Utterances | Mean WER | Mean CER | Mean confidence | Real-time factor |
|---|---|---|---|---|---|
| Urdu | 2 | 0.26 | 0.12 | 0.91 | 0.76 |
| Punjabi | 2 | 0.29 | 0.09 | 0.94 | 0.69 |
| Pashto | 2 | 0.47 | 0.27 | 0.89 | 0.82 |
| Sindhi | 2 | 0.12 | 0.04 | 0.95 | 0.78 |

Real-time factor = processing time / audio length (below 1 is faster than real time).