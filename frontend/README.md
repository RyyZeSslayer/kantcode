# Frontend — React (Vite)

React 19 + Vite 8 single-page app. It calls the FastAPI backend on
`http://localhost:8000` to display the connection status.

See the [root README](../README.md) for full setup and run instructions.

## Quick start

```bash
npm install
npm run dev      # http://localhost:5173
```

## Configuration

| Variable             | Default              | Description                       |
| -------------------- | -------------------- | --------------------------------- |
| `VITE_API_BASE_URL`  | `http://localhost:8000` | Base URL of the FastAPI backend |

Create a `.env` file in this folder to override the default.

## Scripts

| Command         | Description                     |
| --------------- | ------------------------------- |
| `npm run dev`   | Start the dev server with HMR   |
| `npm run build` | Production build into `dist/`   |
| `npm run lint`  | Lint with oxlint                |
| `npm run preview` | Preview the production build   |
