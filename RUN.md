# How to run Awaaz Business

You need **Docker Desktop** (Windows, macOS or Linux) and about 4 GB of free RAM.

1. **Unzip** the folder and open PowerShell in it.
2. **Create the settings file** (generates new secrets):
   ```powershell
   powershell -ExecutionPolicy Bypass -File setup.ps1
   ```
   It asks for a Groq API key:
   - **With a key** (free at https://console.groq.com, no card): the microphone works.
   - **Press Enter to skip**: everything works, but you type commands instead of speaking them.
3. **Start Docker Desktop**, wait for "Engine running", then:
   ```powershell
   docker compose up -d --build --wait
   ```
   The first build takes 5–10 minutes; later starts take about a minute.
4. **Open http://localhost:3000**.

## Trying it

1. Click **دکاندار (Shop owner)** and enter any mobile number, e.g. `03001234567`.
2. The login code is a simulated SMS, printed in the API log:
   ```powershell
   docker compose logs api | Select-String "DEV OTP"
   ```
3. Choose a language and give the shop a name.
4. Press the orange mic and speak (Groq mode), or use **Type (testing)**:
   - `New customer Bilal 03211234567`
   - `Bilal bought 3 kg rice for 900 and he paid 400`
   - `How much money is pending?`
5. Check the card and press **ٹھیک ہے (Confirm)**. The bill appears under **بل (Bills)**.
6. **Customer side:** in a private window choose **گاہک (Customer)** and log in with `03211234567`.

## Stopping

```powershell
docker compose stop
```

Groq mode covers Urdu, Punjabi, Pashto and Sindhi. Balochi needs the local models (about 4 GB), which are not
in the zip: download them with `ai/scripts/download_models.py` (see README.md, "Real speech"). Without them, a
Balochi command fails with an error message. The full documentation is in README.md and docs/report.
