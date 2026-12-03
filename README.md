# kantcode — Full-Stack Skeleton

A minimal full-stack starter application:

- **Backend:** Python + [FastAPI](https://fastapi.tiangolo.com/) served by Uvicorn (`backend/`)
- **Frontend:** React 19 + [Vite](https://vite.dev/) (`frontend/`)

The frontend fetches `GET /api/health` (and `GET /api/hello`) from the backend on
page load and displays the result, so you can immediately confirm the two
services are connected.

---

## Table of contents

1. [Project structure](#project-structure)
2. [Prerequisites](#prerequisites)
   - [Windows](#windows)
   - [macOS](#macos)
   - [Linux](#linux)
   - [Arch Linux](#arch-linux)
3. [Setup](#setup)
   - [Backend (FastAPI)](#backend-fastapi)
   - [Frontend (React + Vite)](#frontend-react--vite)
4. [Running the application](#running-the-application)
5. [Verifying the connection](#verifying-the-connection)
6. [API reference](#api-reference)
7. [Configuration](#configuration)
8. [Troubleshooting](#troubleshooting)
9. [Common development tasks](#common-development-tasks)

---

## Project structure

```
kantcode/
├── README.md               # this file
├── backend/
│   ├── app/
│   │   ├── __init__.py
│   │   ├── main.py         # FastAPI app, CORS middleware, router wiring
│   │   └── api.py          # /api/health and /api/hello endpoints
│   ├── requirements.txt    # pinned Python dependencies
│   ├── .venv/              # virtual environment (git-ignored)
│   └── .gitignore
└── frontend/
    ├── index.html
    ├── vite.config.js
    ├── package.json
    ├── src/
    │   ├── main.jsx        # React entry point
    │   ├── App.jsx         # fetches the API and renders the status
    │   ├── App.css
    │   └── index.css
    └── .env.example        # VITE_API_BASE_URL override template
```

---

## Prerequisites

You need **Python 3.10+** and **Node.js 18+** (which includes `npm`).

### Windows

1. **Python:** download the installer from <https://www.python.org/downloads/>
   and run it. **Important:** tick *"Add python.exe to PATH"* on the first
   installer screen.
2. **Node.js:** download the LTS installer from <https://nodejs.org/> (the
   default "LTS" option is fine) and run it. `npm` is included.
3. Verify in **PowerShell** or **Command Prompt**:

   ```powershell
   python --version     # Python 3.10 or newer
   node --version       # v18 or newer
   npm --version
   ```

   If `python` opens the Microsoft Store instead of printing a version, either
   install Python from python.org as above, or run `py --version` and use `py
   -3` wherever `python` appears below.

### macOS

1. Install the Xcode Command Line Tools (if not already installed):

   ```bash
   xcode-select --install
   ```

2. **Python:** macOS no longer ships Python. Install it with one of:

   ```bash
   # Homebrew (recommended)
   brew install python
   ```

   or download the installer from <https://www.python.org/downloads/macos/>.

3. **Node.js:** use Homebrew or nvm:

   ```bash
   brew install node
   ```

   ```bash
   # or with nvm (https://github.com/nvm-sh/nvm)
   nvm install --lts
   nvm use --lts
   ```

4. Verify:

   ```bash
   python3 --version
   node --version
   npm --version
   ```

### Linux (Debian / Ubuntu / Fedora / generic)

```bash
# Debian / Ubuntu
sudo apt update
sudo apt install python3 python3-venv python3-pip nodejs npm

# Fedora
sudo dnf install python3 python3-pip nodejs npm
```

> **Note on PEP 668:** modern distros mark the system Python as
> *"externally managed"*, so `pip install <package>` outside a virtual
> environment fails with `error: externally-managed-environment`. This is
> intentional — always install packages inside the project's `.venv`
> (see below). This project never installs anything globally.

Verify:

```bash
python3 --version
node --version
npm --version
```

### Arch Linux

```bash
sudo pacman -S python python-pip nodejs npm
```

Optionally, install newer or AUR-only packages with your AUR helper:

```bash
# Example: install a specific Node version from the AUR
paru -S nvm
```

Verify:

```bash
python --version    # Arch's `python` is /usr/bin/python
node --version
npm --version
```

> This project was set up and tested on Arch Linux. All Python packages are
> installed into `backend/.venv`, so **no `sudo` or `paru` commands are needed
> after the prerequisites above are installed** — this also avoids PEP 668
> errors and keeps your system Python clean.

---

## Setup

Clone the repository (if you haven't already), then set up each half of the
app. You only need to do this once.

### Backend (FastAPI)

The virtual environment isolates the project's Python dependencies from the
system interpreter.

#### Linux / macOS (including Arch)

```bash
cd backend
python -m venv .venv            # or: python3 -m venv .venv
source .venv/bin/activate       # activate the venv
pip install --upgrade pip
pip install -r requirements.txt
```

#### Windows (PowerShell)

```powershell
cd backend
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
```

#### Windows (Command Prompt)

```bat
cd backend
py -3 -m venv .venv
.venv\Scripts\activate.bat
python -m pip install --upgrade pip
pip install -r requirements.txt
```

> If `requirements.txt` is missing or you want to regenerate it after adding
> packages, run `pip freeze > requirements.txt` **while the venv is active**.

### Frontend (React + Vite)

```bash
cd frontend
npm install
```

This installs React, Vite, and the React plugin into `frontend/node_modules/`
(git-ignored). Nothing is installed globally.

> The project is already scaffolded with Vite. If you ever need to recreate it
> from scratch: `npm create vite@latest frontend -- --template react`.

---

## Running the application

You need **two terminals** — one for the backend, one for the frontend.

### Terminal 1 — Backend (port 8000)

```bash
cd backend
source .venv/bin/activate       # Windows: .venv\Scripts\activate
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

(Without activating the venv: `backend/.venv/bin/uvicorn app.main:app --reload`.)

- API root: <http://127.0.0.1:8000/>
- Interactive API docs (Swagger UI): <http://127.0.0.1:8000/docs>

> Run `uvicorn` from inside `backend/` so Python can find the `app` package.

### Terminal 2 — Frontend (port 5173)

```bash
cd frontend
npm run dev
```

Open <http://localhost:5173> in your browser.

---

## Verifying the connection

1. With **both** servers running, open <http://localhost:5173>.
2. The page shows a **"Backend connectivity"** card:
   - ✅ **Connected** — you'll see `Backend is up and running!` and
     `Hello, kantcode!`, meaning the React app successfully called the
     FastAPI backend.
   - ❌ **Connection failed** — the backend isn't running (or the URL is
     wrong). Check Terminal 1 for errors, then hit **Retry**.
3. You can also hit the API directly:

   ```bash
   curl http://127.0.0.1:8000/api/health
   # {"status":"ok","message":"Backend is up and running!"}
   ```

---

## API reference

| Method | Path           | Description                                        |
| ------ | -------------- | -------------------------------------------------- |
| `GET`  | `/`            | API root with a pointer to the docs                |
| `GET`  | `/api/health`  | Health check — used by the frontend                |
| `GET`  | `/api/hello`   | Greeting; optional query param `?name=YourName`    |
| `GET`  | `/docs`        | Swagger UI (auto-generated interactive docs)       |

Examples:

```bash
curl "http://127.0.0.1:8000/api/hello?name=Arch"
# {"message":"Hello, Arch!"}
```

---

## Configuration

### Backend — CORS

CORS is configured in `backend/app/main.py` via FastAPI's
`CORSMiddleware`. The default allowed origins are the Vite dev server and
common local ports:

```python
allow_origins=[
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
],
```

If you deploy the frontend elsewhere, add its origin (or use your real
domain) to this list — otherwise the browser will block cross-origin requests.

### Frontend — API base URL

The frontend calls `http://localhost:8000` by default. Override it by
creating `frontend/.env`:

```bash
cp frontend/.env.example frontend/.env
```

```ini
VITE_API_BASE_URL=http://192.168.1.10:8000
```

Restart `npm run dev` after changing `.env`.

### Ports

| Service  | Default port | Change it with                                             |
| -------- | ------------ | ---------------------------------------------------------- |
| Backend  | `8000`       | `uvicorn ... --port <port>` (remember CORS origins)        |
| Frontend | `5173`       | `vite --port <port>` or `server.port` in `vite.config.js`  |

---

## Troubleshooting

**`error: externally-managed-environment` (PEP 668) when running pip**
You pip-installed outside a virtual environment. Activate it first:

```bash
cd backend && source .venv/bin/activate   # Windows: .venv\Scripts\activate
```

Never use `pip install --break-system-packages` for this project.

**`uvicorn: command not found`**
The venv isn't activated, or you installed packages elsewhere. Activate it
(see above), or call it directly: `backend/.venv/bin/uvicorn app.main:app`.

**`ModuleNotFoundError: No module named 'app'`**
You ran `uvicorn` from the wrong directory — `cd backend` first.

**Frontend shows "Connection failed"**
- Is the backend running in another terminal?
- Did you open the frontend on port **5173**? (If you changed the frontend
  port, add the new origin to `allow_origins` in `backend/app/main.py`.)
- Check the backend terminal for errors.

**Port already in use**
- Backend: `lsof -i :8000` (or `netstat -ano | findstr 8000` on Windows), then
  free the port or start with `--port 8001` and update `VITE_API_BASE_URL`.
- Frontend: Vite will prompt to use the next free port, or pass
  `npm run dev -- --port 5174`.

**`nvm: command not found` / wrong Node version**
Install and use an LTS Node via nvm: `nvm install --lts && nvm use --lts`.

**Arch Linux: `pip` refuses to install / system Python errors**
Expected — Arch's Python is externally managed (PEP 668). All dependencies
belong in `backend/.venv`; you should never need `sudo pip`.

**Windows: activation script blocked**
If PowerShell refuses `Activate.ps1`, run once:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

---

## Common development tasks

**Add a backend endpoint** — edit `backend/app/api.py`:

```python
@router.get("/items", tags=["demo"])
def list_items() -> dict:
    return {"items": []}
```

It's automatically served at `/api/items` (the router is mounted with
`prefix="/api"` in `main.py`). Uvicorn `--reload` picks the change up
immediately. Try it at <http://127.0.0.1:8000/docs>.

**Add a Python dependency** — with the venv active:

```bash
pip install some-package
pip freeze > requirements.txt
```

**Add a frontend dependency**:

```bash
cd frontend && npm install some-package
```

**Production build**:

```bash
cd frontend && npm run build     # output in frontend/dist/
# serve dist/ with any static host, or mount it from FastAPI
```

**Lint the frontend**:

```bash
cd frontend && npm run lint
```
