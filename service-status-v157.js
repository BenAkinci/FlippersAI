// v0.157: tell people when the AI is down, instead of letting every analysis fail quietly.
//
// On 21 Nov 2026 the OpenAI account ran out of credit and Analyse, screenshot autofill and
// Deal Radar failed for nine days with nothing on screen saying why. This asks the public
// `health` function once per page load whether the AI provider actually answers, and if it
// does not, shows one plain line at the top of the app and records it in error_events.
//
// It never blocks the app: saved deals, Pipeline and Stock still work without the AI.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4'

const supabase = createClient('https://msmpigerejpxepkylkxz.supabase.co', 'sb_publishable_PtTF2JaOtkV86zDg_Vf-bw_Vg0nCSpZ')

const MESSAGES = {
  billing: 'AI analysis is offline: the AI provider account needs credit. Your saved deals and stock are fine.',
  auth: 'AI analysis is offline: the AI provider key was rejected. Your saved deals and stock are fine.',
  missing_key: 'AI analysis is offline: no AI provider key is set. Your saved deals and stock are fine.',
  rate_limited: 'AI analysis is busy right now. If an analysis fails, try again in a few minutes.',
  timeout: 'AI analysis is responding slowly right now. Analyses may take longer than usual.',
  error: 'AI analysis is having problems right now. If an analysis fails, try again shortly.'
}

function showBanner(text) {
  if (document.getElementById('fa-service-status')) return
  const bar = document.createElement('div')
  bar.id = 'fa-service-status'
  bar.setAttribute('role', 'status')
  bar.textContent = text
  bar.style.cssText = [
    'position:sticky', 'top:0', 'z-index:1000', 'padding:10px 16px',
    'background:var(--brand-orange-soft,#fff1e6)', 'color:#5a2a00',
    'border-bottom:1px solid var(--brand-orange,#f07a1a)',
    'font:500 14px/1.4 inherit', 'text-align:center'
  ].join(';')
  document.body.prepend(bar)
}

async function check() {
  // The extension side panel embeds the site; one banner in the panel is enough, so no special case.
  try {
    const { data, error } = await supabase.functions.invoke('health', { method: 'GET' })
    if (error || !data || data.ai === 'ok' || !data.ai) return
    showBanner(MESSAGES[data.ai] || MESSAGES.error)
    window.flippersLog?.error('service.status', `AI provider ${data.ai}`, String(data.ai_detail || '').slice(0, 300))
  } catch {
    // If health itself cannot be reached, Supabase is down too and the app shows its own errors.
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check, { once: true })
else check()
