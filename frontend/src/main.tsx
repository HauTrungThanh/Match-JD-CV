import { createRoot } from 'react-dom/client'

const root = document.getElementById('root')
if (!root) throw new Error('Missing root element')
createRoot(root).render(<main>
  <h1>Match JD-CV</h1>
  <p>Nền chung trước khi nhập frontend, backend và hạ tầng từ JD-Match-Cv.</p>
  <p><a href="/api/health">Trạng thái backend</a></p>
</main>)
