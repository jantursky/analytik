import { useEffect, useState, type ReactNode } from 'react'

type Theme = 'system' | 'light' | 'dark'

/** Also read by the inline script in index.html, which applies the choice before the first paint. */
const THEME_KEY = 'analytik-demo-theme'

const OPTIONS: readonly { id: Theme; label: string; icon: ReactNode }[] = [
  {
    id: 'system',
    label: 'System theme',
    icon: (
      <>
        <rect x="3" y="4" width="18" height="13" rx="2" />
        <path d="M8 21h8M12 17v4" />
      </>
    ),
  },
  {
    id: 'light',
    label: 'Light theme',
    icon: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
      </>
    ),
  },
  { id: 'dark', label: 'Dark theme', icon: <path d="M21 13a9 9 0 1 1-10-10 7 7 0 0 0 10 10z" /> },
]

function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  } catch {
    return 'system'
  }
}

/** System, light or dark, kept in this browser. The dashboard picks it up from the data-theme on the page. */
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>(readTheme)
  useEffect(() => {
    if (theme === 'system') document.documentElement.removeAttribute('data-theme')
    else document.documentElement.dataset.theme = theme
    try {
      if (theme === 'system') localStorage.removeItem(THEME_KEY)
      else localStorage.setItem(THEME_KEY, theme)
    } catch {
      // Private mode: the theme just isn't remembered.
    }
  }, [theme])
  return (
    <div className="segmented theme-switch" role="group" aria-label="Color theme">
      {OPTIONS.map(({ id, label, icon }) => (
        <button
          key={id}
          type="button"
          aria-label={label}
          title={label}
          aria-pressed={theme === id}
          onClick={() => {
            setTheme(id)
          }}
        >
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {icon}
          </svg>
        </button>
      ))}
    </div>
  )
}
