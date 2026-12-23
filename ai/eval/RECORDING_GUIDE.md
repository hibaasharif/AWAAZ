# Recording the per-language evaluation set

The assignment asks for at least 10 recorded commands per language, with at least 3 novel ones.
Recordings must come from real people: the evaluation cannot be faked, and I (the AI assistant)
cannot produce them.

## What to record

For each language you can (Urdu, Punjabi, Pashto, Sindhi, Balochi):

1. **c01–c10:** say the 10 core commands below **in your own words** in that language. They don't
   need to match the written sentences in `testset.json`; natural speech is the point. Those
   sentences were drafted by an AI assistant, so please also tell us if any of them is wrong.
2. **n01–n03 (novel):** three commands of your own that are not on the list. Write the English
   meaning next to each in `recordings/<lang>/novel.txt`, one line per file, for example
   `n01: Imran bought 2 suits for 7000 each`.

| ID | Meaning (English) |
|---|---|
| c01 | Ahmed bought a sewing machine for 12,000 rupees and paid 2,000. |
| c02 | Who hasn't paid this month? |
| c03 | Add 50 packets of tea at 400 rupees each. |
| c04 | Send a reminder to Sana. |
| c05 | How much did I sell today? |
| c06 | Bilal paid 1,500 rupees. |
| c07 | I paid the electricity bill of 3,500 rupees. |
| c08 | Who is my best customer this month? |
| c09 | Give Ahmed 500 rupees off his last bill. |
| c10 | What will the weather be like tomorrow? |

## How to record

* Any phone voice recorder is fine (m4a, mp3, wav, ogg or webm). Keep each clip under 30 seconds,
  in a quiet room, one command per file.
* Name the files `c01.m4a` … `c10.m4a`, `n01.m4a` …, and put them in
  `D:\Awaaz\ai\eval\recordings\<lang>\` where `<lang>` is `ur`, `pa`, `ps`, `sd` or `bal`.
* Record only people who agree to it. The files stay on this computer and are used only for this
  evaluation (they are git-ignored).

## Then run

```powershell
cd D:\Awaaz\ai; $env:HF_HOME='D:\Awaaz\.cache\huggingface'; $env:HF_HUB_OFFLINE='1'; .\.venv\Scripts\python.exe scripts\evaluate.py audio
```

The results go to `docs/report/test_evidence/language_eval/audio_e2e.*` and into the report
automatically on the next `render.ps1`.
