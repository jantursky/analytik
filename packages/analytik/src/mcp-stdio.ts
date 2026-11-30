/** The address of the MCP endpoint for the API base of a deployment (`https://stats.example.com/api`). */
export function mcpUrl(url: string): string {
  const base = url.replace(/\/+$/, '')
  return base.endsWith('/v1/mcp') ? base : `${base}/v1/mcp`
}

interface StdioOptions {
  url: string
  key: string
  /** Lines of text, one JSON-RPC message each. */
  input: AsyncIterable<string>
  write: (line: string) => void
  fetcher?: typeof fetch
}

/**
 * Serves MCP over standard input and output for clients that start a program: each line is sent to the HTTP endpoint
 * with the key, and each answer is written as one line. Notifications get no answer, as over HTTP.
 */
export async function runMcpStdio({ url, key, input, write, fetcher = fetch }: StdioOptions): Promise<void> {
  const endpoint = mcpUrl(url)
  for await (const line of input) {
    if (!line.trim()) continue
    let id: unknown = null
    try {
      id = (JSON.parse(line) as { id?: unknown }).id ?? null
    } catch {
      // The endpoint answers a message it cannot read with a parse error.
    }
    try {
      const response = await fetcher(endpoint, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: line,
      })
      const answer = await response.text()
      // The HTTP error bodies of the server (a wrong key, a rate limit) are not JSON-RPC: wrap them.
      if (response.status === 202 || !answer) continue
      const parsed = JSON.parse(answer) as { jsonrpc?: string; error?: unknown }
      write(
        parsed.jsonrpc
          ? JSON.stringify(parsed)
          : JSON.stringify({
              jsonrpc: '2.0',
              id,
              error: { code: -32000, message: (parsed as { error?: string }).error ?? 'request failed' },
            }),
      )
    } catch (error) {
      write(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message: (error as Error).message } }))
    }
  }
}
