import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from './App'
import './index.css'

// View Transitions に対応している端末では、画面の切り替えを滑らせる(CSS が .page-enter の動きを止める目印)
if ('startViewTransition' in document) document.documentElement.dataset.vt = '1'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
