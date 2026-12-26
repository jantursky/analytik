import { useEffect, useState } from 'react'

import { CheckIcon, CopyIcon } from './components'
import { AGENT_PROMPT, INSTALL_COMMAND } from './lib/hero'

function Pill({ label, text, prompt }: { label: string; text: string; prompt?: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => {
      setCopied(false)
    }, 1600)
    return () => {
      window.clearTimeout(timer)
    }
  }, [copied])
  return (
    <>
      <button
        type="button"
        className="btn pill"
        aria-label={label}
        data-copied={copied}
        onClick={() => {
          void navigator.clipboard.writeText(text).then(
            () => {
              setCopied(true)
            },
            () => {
              setCopied(false)
            },
          )
        }}
      >
        {prompt === undefined ? (
          <span>
            <span aria-hidden="true">$ </span>
            {text}
          </span>
        ) : (
          <span>{prompt}</span>
        )}
        {copied ? <CheckIcon /> : <CopyIcon />}
      </button>
      <span className="sr-only" role="status">
        {copied ? 'Copied' : ''}
      </span>
    </>
  )
}

/** The two things a visitor takes away: the install command and a one-line prompt for a coding assistant. */
export function HeroPills() {
  return (
    <div className="pills">
      <Pill label={`${INSTALL_COMMAND}, copy`} text={INSTALL_COMMAND} />
      <Pill label="Copy prompt for AI" text={AGENT_PROMPT} prompt="Copy prompt for AI" />
    </div>
  )
}
