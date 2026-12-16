import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { useApp } from './lib/useSnapshot'
import { Settings } from './settings/Settings'
import { Widget } from './widget/Widget'

const view = location.hash.replace('#', '') === 'settings' ? 'settings' : 'widget'
document.body.dataset.view = view

function App() {
  const app = useApp()
  if (!app) return null
  return view === 'settings' ? <Settings {...app} /> : <Widget {...app} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
