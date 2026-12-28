import '../dashboard/styles.css'

import { createRoot } from 'react-dom/client'

import { Dashboard } from '../dashboard'

// The page the server sends carries the API path on the root element.
const root = document.getElementById('root')
if (root) {
  const { api, brandName, brandLogo } = root.dataset
  const brand = brandName ? { name: brandName, ...(brandLogo && { logo: <img src={brandLogo} alt="" /> }) } : undefined
  createRoot(root).render(<Dashboard api={api ?? '/api'} brand={brand} urlState />)
}
