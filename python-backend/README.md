# Python Backend

FastAPI backend for the AI turtle soup host.

## Local-first storage

The backend uses SQLite by default:

```text
python-backend/data/turtle-soup.local.db
```

Tables and built-in soups are created automatically during startup. No external database setup is required.

## Run

From the project root, run:

```powershell
.\Start-TurtleSoup.bat
```

Or start manually:

```powershell
cd python-backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Open:

```text
http://127.0.0.1:8000/
```

## API Key

DeepSeek API Key is normally entered in the frontend API Key dialog. The backend also supports `.env` for local testing, but it is optional.
