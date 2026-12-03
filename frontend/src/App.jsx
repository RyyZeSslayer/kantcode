import { useCallback, useEffect, useState } from 'react'
import './App.css'

// Where the FastAPI backend lives. Override with VITE_API_BASE_URL if needed,
// e.g. VITE_API_BASE_URL=http://192.168.1.10:8000 in a .env file.
const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000'

function App() {
  const [health, setHealth] = useState(null)
  const [hello, setHello] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)

  // Only called after an await point or from event handlers, so state updates
  // never happen synchronously inside the effect.
  const fetchData = useCallback(async () => {
    try {
      const [healthRes, helloRes] = await Promise.all([
        fetch(`${API_BASE}/api/health`),
        fetch(`${API_BASE}/api/hello?name=kantcode`),
      ])
      if (!healthRes.ok) {
        throw new Error(`Backend responded with status ${healthRes.status}`)
      }
      setHealth(await healthRes.json())
      if (helloRes.ok) {
        setHello(await helloRes.json())
      }
    } catch (err) {
      setHealth(null)
      setHello(null)
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- data fetching on mount; updates happen after await
    fetchData()
  }, [fetchData])

  const refresh = () => {
    setLoading(true)
    setError(null)
    fetchData()
  }

  return (
    <main className="app">
      <h1>kantcode</h1>
      <p className="subtitle">Full-stack skeleton — React (Vite) + FastAPI</p>

      <section className="card">
        <h2>Backend connectivity</h2>

        {loading && <p className="status loading">Contacting the backend…</p>}

        {error && (
          <div className="status error">
            <strong>Connection failed.</strong>
            <p>
              Could not reach the backend at <code>{API_BASE}</code>. Make sure
              it is running (<code>npm run dev</code> is not enough — start the
              API with <code>uvicorn</code>, see the root README).
            </p>
            <p className="detail">Error: {error}</p>
            <button type="button" onClick={refresh}>
              Retry
            </button>
          </div>
        )}

        {!loading && !error && health && (
          <div className="status ok">
            <p>
              <span className="badge">✓</span> {health.message}
            </p>
            {hello && (
              <p>
                <span className="badge">✓</span> {hello.message}
              </p>
            )}
            <p className="detail">
              <code>GET {API_BASE}/api/health</code> responded successfully —
              frontend and backend are connected.
            </p>
            <button type="button" onClick={refresh}>
              Refresh
            </button>
          </div>
        )}
      </section>
    </main>
  )
}

export default App
