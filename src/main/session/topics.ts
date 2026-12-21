import { impliedPrompt, topicTokens as tokens } from './detector'
function bounds(notes: string) {
  const lines = notes.split(/\r?\n/).map(s => s.trim())
  const start = lines.findIndex(s => /^@questions( semantic)?$/.test(s))
  const end = lines.indexOf('@end', start+1)
  return {lines,start,end}
}

// Profile notes are also sent to the answer provider as confirmed personal facts.
export function personalNotes(notes: string) {
  const {start,end} = bounds(notes)
  if (start < 0) return notes
  const raw = notes.split(/\r?\n/)
  return raw.slice(0,start).concat(end < 0 ? [] : raw.slice(end+1)).join('\n')
}

// Opt in per profile. Only the marked lines are indexed.
function score(a: Set<string>, b: Set<string>) {
  const n = [...a].filter(w => b.has(w)).length
  return n < 2 ? 0 : 2 * n / (a.size + b.size)
}
function cosine(a: number[], b: number[]) {
  const dot = (x: number[], y: number[]) => x.reduce((s,v,i) => s + v*y[i], 0)
  return a.length === b.length ? dot(a,b) / Math.sqrt(dot(a,a)*dot(b,b)) : 0
}

// Optional local multilingual model. No redirects, retries or cloud fallback.
async function embed(input: string[], signal: AbortSignal): Promise<number[][]> {
  const res = await fetch('http://127.0.0.1:11434/api/embed', {
    method: 'POST', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'bge-m3', input })
  })
  if (!res.ok) throw new Error('Local embedding unavailable')
  const { embeddings } = await res.json() as { embeddings: number[][] }
  if (embeddings.length !== input.length) throw new Error('Incomplete embeddings')
  return embeddings
}

export class Topics {
  private rows: Set<string>[]
  private vectors?: number[][]
  private controller = new AbortController()
  private queue: Promise<void> = Promise.resolve()
  private pending = 0
  constructor(notes: string, private warn: () => void = () => {}) {
    const {lines,start,end} = bounds(notes)
    const list = start < 0 || end < 0 ? [] : lines.slice(start+1,end)
      .map(s => s.replace(/^(?:[-•*]|\d+[.)])\s*/, '').slice(0,240)).filter(Boolean).slice(0,200)
    this.rows = list.map(tokens)
    if (list.length && lines[start] === '@questions semantic') {
      const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(30000)])
      embed(list, signal).then(v => { this.vectors = v }).catch(() => {
        if (!this.controller.signal.aborted) warn()
      })
    }
  }
  stop() { this.controller.abort() }

  check(text: string, done: (match: boolean) => void, broad = false) {
    if (!this.rows.length) return done(false)
    const words = tokens(text)
    const eligible = words.size >= 2 && words.size <= 22 &&
      !/(?:^|\s)(?:вже|вчора|потім|згодом|пропустимо|обговорили|розглянули|розповім|дякую|зрозуміло|не треба|не будемо)(?:$|[^\p{L}])/iu.test(text)
    // Prevent a long shared prefix from masking a different protocol or version.
    const ids = (set: Set<string>) => [...set].filter(w => /^[a-z0-9]+$/.test(w)).sort().join(' ')
    const spokenIds = ids(words)
    const direct = eligible && this.rows.some(row => score(words,row) >= 0.8 && ids(row) === spokenIds)
    const vectors = this.vectors
    const askModel = eligible && !direct && vectors && this.pending < 3 &&
      !(broad && impliedPrompt(text, 'broad'))
    if (!this.pending && !askModel) return done(direct)
    const deadline = Date.now() + 1600
    this.pending++
    this.queue = this.queue.then(async () => {
      const left = deadline - Date.now()
      let hit = direct
      if (askModel && vectors && left > 0 && !this.controller.signal.aborted) {
        try {
          const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(left)])
          const [query] = await embed([text.slice(0,500)],signal)
          hit = vectors.some((row,i) => cosine(row,query) >= 0.82 && (!spokenIds || !ids(this.rows[i]) || ids(this.rows[i]) === spokenIds))
        } catch { if (!this.controller.signal.aborted) this.warn() }
      }
      this.pending--
      if (!this.controller.signal.aborted) done(hit)
    }).catch(() => this.warn())
  }
}
