# Storage Configuration — Awaaz Business

Project root: `D:\Awaaz`. Everything the project creates lives on D: wherever the tool allows it.
Audit date: 2026-12-16.

## 1. Machine audit (measured, not estimated)

| Item | Value |
|---|---|
| C: free | 6.46 GB (78 GB used) |
| D: free | 124.35 GB |
| E: free | 22.42 GB |
| RAM | 15.7 GB |
| GPU | Intel Iris Xe (integrated, 1 GB) — **no CUDA**, all AI runs on CPU |
| Virtualisation | Hypervisor present (WSL 2 platform available, no distros installed) |
| Node.js | v24.21.0 at `E:\SEMESTER 6\INSTALLATIONS\node.exe` (Node 24 is an Active LTS line; the brief asked for 22 LTS — see §5) |
| Python | 3.13.17 at `C:\Users\ahsan\AppData\Local\Programs\Python\Python313` (pre-existing) |
| Git | 2.56.0 at `E:\SEMESTER 6\mad\Git` |
| Java | Temurin JDK 21 (pre-existing, C:) |
| Docker | **Not installed.** Leftover data folder `D:\docker data\DockerDesktopVMM` (84.46 GB) from an earlier install — left untouched. |
| MongoDB / Redis / Kafka | Not installed natively — will run in Docker |
| VS Code | installed (C:, pre-existing) |
| gh CLI, pandoc, LibreOffice, ffmpeg | not installed |

## 2. Where things are stored

| What | Location | How it is forced to D: |
|---|---|---|
| Source code (web, api, ai, infra) | `D:\Awaaz\apps`, `D:\Awaaz\services`, `D:\Awaaz\infra` | project root |
| Node dependencies | `D:\Awaaz\**\node_modules` | installed in-project |
| npm cache | `D:\npm-cache` | pre-existing `npm config get cache` value |
| pip cache | `D:\Awaaz\.cache\pip` | user env var `PIP_CACHE_DIR` |
| Python virtual env | `D:\Awaaz\ai\.venv` | created in-project |
| Hugging Face models | `D:\Awaaz\.cache\huggingface` | user env var `HF_HOME` |
| PyTorch hub cache | `D:\Awaaz\.cache\torch` | user env var `TORCH_HOME` |
| Playwright browsers | `D:\Awaaz\.cache\playwright` | user env var `PLAYWRIGHT_BROWSERS_PATH` |
| Temporary audio uploads | `D:\Awaaz\data\audio\<tenantId>` — deleted right after interpretation (backstop sweep: files older than 10 min) | API config `AUDIO_DIR` |
| AI models (MMS-1b-all, NLLB-200, Balochi Marian, Qwen2.5-1.5B-Instruct) and FLEURS dev audio | `D:\Awaaz\.cache\huggingface` (about 11 GB incl. FLEURS and models evaluated but not used) | `HF_HOME`; `run.ps1` sets `HF_HUB_OFFLINE=1` so nothing is downloaded at run time |
| Python temp during installs/inference | `D:\Awaaz\.cache\tmp` | `TEMP`/`TMP` set to D: in every install and run script |
| Logs | `D:\Awaaz\logs` | logger config |
| Tooling venv (report preview, diagram export) | `D:\Awaaz\.tools\venv` | created in-project |
| Report, screenshots, diagrams, evidence | `D:\Awaaz\docs\report\...` | project root |
| Docker Desktop program | `C:\Users\ahsan\AppData\Local\Programs\DockerDesktop` (**3.22 GB on C:**) | per-user install chosen by the installer; relocating needs a reinstall |
| Docker images, containers, volumes | `D:\docker wsl\disk\docker_data.vhdx` (WSL 2 engine), distro `D:\docker wsl\main\ext4.vhdx` | Docker Desktop setting `CustomWslDistroDir` — verified 2026-12-16 12:40 (see §4a) |

## 3. Unavoidable C: usage

| Item | Approx. size | Why |
|---|---|---|
| WSL 2 kernel and Windows feature files | ~0.2–0.5 GB | Windows component; cannot be relocated |
| Docker Desktop settings and small state (`%APPDATA%\Docker`, `%LOCALAPPDATA%\Docker`, `C:\ProgramData\DockerDesktop`) | < 0.3 GB | hard-coded by Docker Desktop |
| Pre-existing Python 3.13, Java 21, VS Code | already installed | reused, not reinstalled |

## 4. Docker installation — result (2026-12-16)

Installed by the user: Docker Desktop, client/server 29.10.1, engine **Docker VMM** (not WSL; `wsl -l` shows no distros). Disk image moved to `D:\docker image`. The program itself landed on C: (3.22 GB), so C: free went 6.46 → 3.23 GB; pulling 1.91 GB of images afterwards did **not** reduce C: (3.8 GB free after). VM memory is the default ~1.9 GB; infra uses ~0.72 GB. The old `D:\docker data` folder (a previous sparse disk image) is untouched.

### Original plan (needs the user — administrator / UAC)

The installer is run by the user because it needs an administrator approval.
Installer: `Docker Desktop Installer.exe` from `https://desktop.docker.com/win/main/amd64/` (official, about 600 MB), downloaded to `D:\Awaaz\.cache\tmp`.

```
Start-Process "D:\Awaaz\.cache\tmp\DockerDesktopInstaller.exe" -Verb RunAs -Wait -ArgumentList 'install','--installation-dir=D:\Programs\Docker','--wsl-default-data-root=D:\docker data'
```

After installation verify in Docker Desktop → Settings → Resources → Advanced → *Disk image location* that it shows a path on D:.
The existing `D:\docker data\DockerDesktopVMM` folder is **not** deleted or modified by the project.

## 4a. Engine change on 2026-12-16

The Docker VMM engine (beta) crashed twice when Windows ran out of commit memory while the AI model was first loaded in FP32. Docker's error dialog then switched it to WSL 2, which created a new empty disk on C:. Switching back to Docker VMM failed: its VM no longer booted, even after a PC restart. Docker now uses the standard WSL 2 engine with both of its virtual disks moved to `D:\docker wsl`:

* the empty `docker-desktop` WSL distro on C: was unregistered and its data disk moved to D:;
* `settings-store.json`: `EngineTypeWindows = wsl2`, `CustomWslDistroDir = D:\docker wsl`;
* images were pulled again onto D: and `docker compose up` brought MongoDB, Redis and Kafka back healthy; all 170 API tests pass on the fresh databases;
* the old Docker VMM disk `D:\docker image\DockerDesktopVMM\DockerDesktop.raw` (84 GB sparse) is left untouched. It can be deleted later to recover space on D:, only with the user's approval;
* the Windows page file was moved to D: by the user, which raised the commit limit (about 3.3 GB to 8.6 GB free) and prevents the memory failure that started this.

## 5. Decisions and deviations

* **Node 24 instead of Node 22.** Node 24 is already installed and is an LTS line; installing a second Node only to downgrade would cost space for no benefit. Express 5 and all chosen libraries support Node ≥ 20. Containers use the official `node:22-alpine` image so the deployed runtime matches the brief.
* **CPU-only AI.** No CUDA GPU exists, so model sizes are chosen for CPU inference; a mock/text-injection mode keeps the rest of the system testable without models.

## Phase 7–9 additions (2026-12-16)

| Item | Location | Notes |
|---|---|---|
| Playwright browsers (Chromium + headless shell, ~700 MB) | `D:\Awaaz\.cache\ms-playwright` | set with `PLAYWRIGHT_BROWSERS_PATH` |
| Docker images awaaz-api, awaaz-web, awaaz-ai, zaproxy/zap-stable | Docker WSL2 disk `D:\docker wsl` | built/pulled by `docker compose build` and the ZAP scan |
| ZAP reports | `D:\Awaaz\docs\report\security_evidence\{before,after}` | HTML + JSON |
| Report screenshots | `D:\Awaaz\docs\report\screenshots` | captured by the Playwright test |
| npm packages for web/api | `apps\*\node_modules` on D:, cache `D:\npm-cache` | |
