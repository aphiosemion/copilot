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
it('handles previously unseen prompts without any notes', async () => {
  const decision = async (text: string, mode: 'standard'|'indirect'|'broad') => {
    const q = new QuestionCoordinator('s', DEFAULT_COORDINATOR, () => 'id')
    return q.onUtterance({source:'remote',text,startMs:0,endMs:2000},false,'any',await check(text,''),mode).type
  }
  for (const text of ['Основні властивості інформації.', 'Принцип роботи TCP','Види автентифікації','Мене цікавить структура мережі','Так, далі в нас принципи інформаційної безпеки', 'Класифікація хмарних сервісів']) {
    expect(await decision(text,'indirect')).toBe('new')
  }
  for (const text of ['Основні властивості інформації вже розглянули','Зараз я відкрию презентацію','Добре, зрозуміло','Структура мережі залежить від розміру компанії']) {
    expect((await decision(text,'indirect')) === 'new').toBe(false)
  }
  expect(await decision('Конфіденційність, цілісність та доступність','broad')).toBe('new')
  expect(await decision('Види автентифікації','broad')).toBe('new')
  expect((await decision('Види автентифікації','standard')) === 'new').toBe(false)
})
const spokenCases = {
  direct: [
    'Які існують моделі контролю доступу','В чому суть','Кому належить ключ','Це як?','Де саме','Яка їхня мета','Чи є винятки','Коли застосовують резервування','Чим це зумовлено','Що означає CIDR',
    'Що таке DNS', 'Як працює кеш', 'Навіщо?', 'Які саме?', 'Чому', 'Де використовується TLS',
    'Порівняйте TCP і UDP', 'Назвіть переваги', 'Скільки рівнів', 'Що відбувається далі',
    'Що таке автентифікація?', 'Хто відповідає за оновлення системи', 'У чому різниця між моделями',
    'Для чого потрібен сертифікат', 'На які групи поділяються загрози', 'З чого складається пакет',
    'Яким чином виконується перевірка', 'Можете навести приклад', 'Ну, а як це працює',
    'Добре, тоді що таке NAT', 'Ви можете пояснити різницю', 'Скажіть, будь ласка, що означає SLA',
    'А приклад?', 'Чим відрізняються?', 'Коли саме?', 'Що таке VPN?!', 'Чи обов’язково?', 'Поясніть детальніше'
  ],
  implied: [
    'Наведення прикладів кіберризиків','Функціональні вимоги до системи','Тепер щодо моделей загроз','Способи зберігання даних','Асиметричне шифрування','Характеристики захищеного каналу','Відмінності між IPv4 та IPv6','Математичне сподівання випадкової величини','Мені хотілось би почути про резервування','Засоби захисту периметра',
    'Принцип роботи DNS', 'Мене цікавить структура пакета', 'Види загроз', 'Роль сертифікатів у мережі',
    'Основні властивості інформації', 'Конфіденційність, цілісність та доступність', 'TCP та UDP',
    'Переваги й недоліки віртуалізації', 'Далі в нас мережеві протоколи', 'Наступна тема — управління ризиками',
    'Я б хотів почути ваші міркування про резервування', 'Хотіла б дізнатися більше про аудит',
    'Від вас потрібен приклад', 'Тепер стосовно політик доступу', 'Давайте розберемо види загроз',
    'Кілька слів про сегментацію', 'Визначення поняття ризику', 'Основні підходи до оцінювання',
    'Проблеми розподілених систем', 'Формула повної ймовірності', 'Умови існування розв’язку',
    'Закон великих чисел', 'Теорема Байєса', 'Тепер коротко про кластеризацію'
  ],
  negative: [
    'Тут все добре','Переходимо далі','Мені вас погано чути','Це правильна відповідь','Спасибі за пояснення','Ми завершили цю частину','Зараз буде невелика пауза','Коли повернуся, подивлюся','Давайте продовжимо','Почекайте трішки',
    'Добрий день', 'Як справи?', 'Дякую, зрозуміло', 'Так, все правильно', 'Добре, йдемо далі',
    'Наступне питання', 'Одну хвилинку', 'Можна хвилинку?', 'Чи мене добре чути?', 'Ви мене чуєте?',
    'Як мене видно і чути?', 'Мікрофон увімкнений', 'Зараз покажу слайд', 'Зараз я відкрию презентацію',
    'Повернемося до цього пізніше', 'Давайте зробимо перерву', 'Нічого страшного', 'Тут усе зрозуміло',
    'Ми вже це обговорили', 'Коли буде час, я перевірю', 'Як ми вже говорили раніше',
    'Як бачите, на екрані є графік', 'Що ж, продовжуємо нашу зустріч', 'Мене це не цікавить',
    'Класифікація загроз була на попередньому слайді', 'Принцип роботи я поясню пізніше',
    'Властивості інформації ми розглянули вчора', 'Це гарний приклад', 'Все, на цьому закінчуємо', 'Гаразд'
  ]
}

function conversation() {
  let seq = 0
  const q = new QuestionCoordinator('test',DEFAULT_COORDINATOR,()=>String(++seq))
  const say = (text:string, startMs=0, hold=false, mode:'broad'|'indirect'='indirect') =>
    q.onUtterance({text,source:'remote',startMs,endMs:startMs+1100},hold,'any',false,mode)
  return {q,say}
}
for (const mode of ['indirect','broad'] as const) {
  for (const text of [...spokenCases.direct,...spokenCases.implied,...spokenCases.negative]) {
    it(mode+' / '+text, () => {
      const action = conversation().say(text,0,false,mode)
      expect(action.type === 'new').toBe(!spokenCases.negative.includes(text))
    })
  }
}
it('joins a short ASR fragment only within the continuation window',()=>{
  const {q,say} = conversation()
  expect(say('Що таке...').type).toBe('ignore')
  expect(say('DNS',1900).type).toBe('new')
  expect(q.active?.text).toBe('Що таке DNS')
  q.clear()
  say('Що таке',5000)
  expect(say('VPN',15000).type).toBe('ignore')
})
it('keeps distinct protocol questions in the reading queue',()=>{
  const {q,say} = conversation()
  say('Призначення мережевого обладнання')
  const first = 'Принцип роботи транспортного протоколу TCP'
  const second = 'Принцип роботи транспортного протоколу UDP'
  expect(say(first,2000,true).type).toBe('candidate')
  expect(say(second,4000,true).type).toBe('candidate')
  expect(q.waitingIds.length).toBe(2)
  expect(say(second,6000,true).type).toBe('duplicate')
  q.confirmCandidate(q.waitingIds[0])
  expect(q.waiting?.text).toBe(second)
})
it('keeps an immediate continuation together outside the reading queue',()=>{
  const {say} = conversation()
  expect(say('Розкажіть про роботу планувальника').type).toBe('new')
  expect(say('Які бувають потоки?',1200).type).toBe('revise')
})
