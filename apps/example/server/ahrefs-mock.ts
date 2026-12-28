/** A stand-in for Ahrefs, so the demo can show a Domain Rating: it answers with a made-up number, sends nothing. */
export const ahrefsMock: typeof fetch = (input) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  const domain_rating = url.searchParams.get('target')?.startsWith('shop.') ? 21 : 34
  return Promise.resolve(Response.json({ domain_rating: { domain_rating } }))
}
