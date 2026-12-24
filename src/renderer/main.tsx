import { createRoot } from 'react-dom/client'

function Placeholder(): React.JSX.Element {
  return <main style={{ padding: 40, color: '#F2F0EA', background: '#000', minHeight: '100vh' }}>PseudoOLED</main>
}

const root = document.getElementById('root')
if (root) createRoot(root).render(<Placeholder />)
