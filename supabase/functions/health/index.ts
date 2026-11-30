import 'jsr:@supabase/functions-js/edge-runtime.d.ts'

// v2 (v0.157): health now proves the AI provider actually answers, not just that a key exists.
//
// Why: on 21 Nov 2026 the OpenAI account ran out of credit. The key was still "configured",
// so the old health check said ok while Analyse, screenshot autofill and Deal Radar all failed
// for nine days before anyone noticed.
//
// This endpoint is public (verify_jwt = false) so the site, the daily GitHub check and a person
// with a browser can all read it. To keep it from being used to run up a bill, the probe is the
// smallest request OpenAI accepts (16 output tokens on the cheapest model, a fraction of a cent)
// and the result is cached per instance for 10 minutes.

const CACHE_MS = 10 * 60 * 1000
const PROBE_MODEL = 'gpt-4.1-nano'
let cached: { at: number; body: Record<string, unknown> } | null = null

type AiState = 'ok' | 'missing_key' | 'billing' | 'auth' | 'rate_limited' | 'timeout' | 'error'

function classify(status: number, message: string): AiState {
  const m = message.toLowerCase()
  if (m.includes('billing') || m.includes('not active') || m.includes('quota') || status === 402) return 'billing'
  if (status === 401 || m.includes('api key') || m.includes('invalid_api_key')) return 'auth'
  if (status === 429) return 'rate_limited'
  return 'error'
}

async function probe(): Promise<{ ai: AiState; detail: string }> {
  const key = Deno.env.get('OPENAI_API_KEY')
  if (!key) return { ai: 'missing_key', detail: 'OPENAI_API_KEY is not set' }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 12000)
  try {
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: PROBE_MODEL, input: 'ok', max_output_tokens: 16 })
    })
    if (res.ok) return { ai: 'ok', detail: '' }
    let message = ''
    try { message = (await res.json())?.error?.message || '' } catch { /* body not JSON */ }
    // Never echo anything that could contain the key; the provider's message is enough to act on.
    return { ai: classify(res.status, message), detail: `${res.status} ${message}`.slice(0, 200) }
  } catch (e) {
    const aborted = (e as Error)?.name === 'AbortError'
    return { ai: aborted ? 'timeout' : 'error', detail: aborted ? 'OpenAI did not answer in 12s' : String(e).slice(0, 200) }
  } finally {
    clearTimeout(timer)
  }
}

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Cache-Control': 'no-store'
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  if (!cached || Date.now() - cached.at > CACHE_MS) {
    const { ai, detail } = await probe()
    cached = {
      at: Date.now(),
      body: {
        ok: ai === 'ok',
        ai,
        ai_detail: detail,
        openai_key_configured: ai !== 'missing_key',
        checked_at: new Date().toISOString(),
        service: 'FlippersAI',
        engine: 'health-v2-ai-probe'
      }
    }
  }
  return Response.json(cached.body, { headers })
})
