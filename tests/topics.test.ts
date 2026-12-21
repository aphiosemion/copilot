import { it, expect } from 'vitest'
import { Topics, personalNotes } from '../src/main/session/topics'
import { QuestionCoordinator, DEFAULT_COORDINATOR } from '../src/main/session/coordinator'
const list = '@questions\n1. Принцип роботи TCP\n2. Види автентифікації\n3. Основні властивості інформації\n@end'
const check = (s: string, notes = list) => new Promise<boolean>(resolve => new Topics(notes).check(s, resolve))
it('matches topic variants and ignores unrelated statements', async () => {
  for (const s of ['Принцип функціонування TCP', 'Типи автентифікації', 'Далі у нас властивості інформації']) {
    expect(await check(s)).toBe(true)
  }
  for (const s of ['Добре, дякую', 'Принцип роботи UDP', 'Види автентифікації вже розглянули', 'Я відкрию презентацію']) {
    expect(await check(s)).toBe(false)
  }
  expect(await check('Принцип роботи TCP', 'Принцип роботи TCP')).toBe(false)
})
it('promotes only matched remote topics and retains duplicate suppression', async () => {
  const q = new QuestionCoordinator('s', {...DEFAULT_COORDINATOR, answerUserSource:false}, () => 'id')
  const text = 'Види автентифікації'
  const hit = await check(text)
  const u = {text, startMs: 0, endMs: 1500, source:'remote' as const}
  expect(q.onUtterance({...u,source:'user'},false,'any',hit).type).toBe('ignore')
  expect(q.onUtterance(u,false,'any',hit).type).toBe('new')
  expect(q.onUtterance(u,false,'any',hit).type).toBe('duplicate')
})
it('uses optional local vectors, preserves order and falls back on failure', async () => {
  const original = globalThis.fetch
  const notes = list.replace('@questions', '@questions semantic')
  try {
    let calls = 0
    globalThis.fetch = async () => Response.json({embeddings: calls++ ? [[1,0]] : [[1,0],[0,1],[0,1]]})
    const t = new Topics(notes)
    await new Promise(r => setTimeout(r,0))
    const results: boolean[] = []
    await new Promise<void>(resolve => {
      t.check('Механізм передачі даних', m => results.push(m))
      t.check('Принцип роботи TCP', m => { results.push(m); resolve() })
    })
    expect(results.join()).toBe('true,true')
    expect(calls).toBe(2)
    globalThis.fetch = async () => { throw new Error('offline') }
    expect(await new Promise<boolean>(r => t.check('Інша тема', r))).toBe(false)
    expect(await new Promise<boolean>(r => t.check('Види автентифікації', r))).toBe(true)
    t.stop()
  } finally { globalThis.fetch = original }
})

it('keeps the list out of personal facts and distinguishes protocol names', async () => {
  expect(personalNotes('Before\n' + list + '\nAfter')).toBe('Before\nAfter')
  expect(personalNotes('Plain notes')).toBe('Plain notes')
  expect(await check('Принцип роботи транспортного протоколу UDP',
    '@questions\nПринцип роботи транспортного протоколу TCP\n@end')).toBe(false)
})
