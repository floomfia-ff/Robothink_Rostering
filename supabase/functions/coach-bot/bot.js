// A coach messages the bot privately and gets their own week. Plain web APIs only, so `npm test` can run it with a
// pretend Telegram and database; index.ts plugs in the real ones.
//
// The bot token is part of every Telegram address. Never log or return an address, or an error that may quote one.
import { addDays, availability, currentMonday, DAY_KEYS, HALVES, LEAVE, leaveOn, weekShell } from '../roster/logic.js'

const COMMANDS = [['week', 'Your days this week'], ['next', 'Your days next week'], ['name', 'Change which coach you are']]
const HELP = COMMANDS.map(([c, what]) => `/${c} ${what}`).join('\n')
const SORRY = "Sorry, I couldn't look that up just now. Please try again in a minute."

const safe = (text) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const spaced = (label) => label.replaceAll('-', ' ') // "28-Dec to 3-Jan" -> "28 Dec to 3 Jan"

// Where the coach is that day, from the copy that was sent. The same rules as coachDay() on the site.
const dayOf = (roster, i, coach) => {
  const state = availability(roster, coach.id, DAY_KEYS[i])
  const { leave = 'off', half } = leaveOn(roster, coach.id, DAY_KEYS[i])
  if (state === 'off') return { off: leave === 'off' ? 'Off' : LEAVE[leave][1] }
  if (state !== 'available') return {} // X, or not on the roster when it was sent: only a real day off may say Off
  const block = roster.days[i].blocks.find((b) => b.coaches.some((c) => c.id === coach.id))
  const part = half && { hours: HALVES[half].hours, leave: LEAVE[leave][1].toLowerCase() }
  if (block) return { block, part }
  return coach.employment_type === 'intern' && i < 5 ? { wcp: true, part } : {}
}

export function weekText(id, sent, coach, coaches, today) {
  const week = weekShell(id)
  const title = `📅 <b>${safe(coach.name)}, ${spaced(week.label)}</b>`
  if (!sent) return `${title}\n\nI don't have the roster for these dates yet. If it's already in the group, please check the picture there.`
  const names = new Map(coaches.map((c) => [c.id, c.name]))
  const role = (c) => ({ lead: ' (Lead)', shadow: ' (Shadow)' })[c.role] ?? ''
  const days = week.days.map((_, i) => dayOf(sent.roster, i, coach))
  const lines = days.map(({ block, wcp, off, part }, i) => {
    const date = addDays(id, i)
    const { label, date: short } = week.days[i]
    const head = `<b>${label[0]}${label.slice(1).toLowerCase()} ${spaced(short)}</b>${date === today ? ' · today' : ''}`
    const half = part && `Half day: ${part.hours} (½ ${part.leave})`
    if (!block) return [head, wcp ? `📍 WCP, ${part ? part.hours : '10am'}` : off || 'Not rostered', half].filter(Boolean).join('\n')
    const others = block.coaches.filter((c) => c.id !== coach.id).map((c) => safe(names.get(c.id) ?? '?') + role(c))
    const times = block.slots.map((s) => s.time).filter(Boolean).join(', ') || (block.kind === 'lesson' ? 'Time not on the lesson plan yet' : '')
    return [head, `📍 ${safe(block.name)}${role(block.coaches.find((c) => c.id === coach.id))}`, times && `🕒 ${safe(times)}`, half, others.length && `With ${others.join(', ')}`].filter(Boolean).join('\n')
  })
  const intern = coach.employment_type === 'intern'
  if (!days.some((d) => d.block || d.wcp || d.off)) return `${title}\n\nYou're not on the roster for these dates.`
  const note = intern ? 'Interns report to WCP at 10am on weekdays.' : 'On weekdays, part-timers report 30 minutes before the lesson.'
  const at = new Date(sent.sent_at).toLocaleString('en-GB', { timeZone: 'Asia/Singapore', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
  return `${title}\n\n${lines.join('\n\n')}\n\n${note}\n<i>As sent to the group on ${at}.</i>`
}

// Telegram adds this code to every message it passes on. It is worked out from the bot token, so only Telegram and this
// function know it, and nobody has to set another secret.
export async function secretFor(bot) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`coach-bot webhook ${bot}`))
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function handle(req, { env, fetch, now }) {
  const [bot, group, base, key] = ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'].map(env)
  if (req.method !== 'POST') return Response.json({ error: 'Only POST is supported.' }, { status: 405 })
  if (!bot || !group) return Response.json({ error: 'Set up send-roster first: the bot token or the group is missing.' }, { status: 503 })
  const wait = () => AbortSignal.timeout(10000)
  const telegram = async (method, body) =>
    (await fetch(`https://api.telegram.org/bot${bot}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: wait() })).json()

  // Telegram gives a group a new id when it is upgraded, and names it when the old one is used.
  const inTheGroup = async (user_id) => {
    const answer = await telegram('getChatMember', { chat_id: group, user_id })
    const moved = answer.parameters?.migrate_to_chat_id
    return moved ? telegram('getChatMember', { chat_id: moved, user_id }) : answer
  }

  // Tells Telegram where to deliver messages. It always sets the same thing, so it does no harm if a stranger calls it.
  if (new URL(req.url).pathname.endsWith('/setup')) {
    try {
      const hook = await telegram('setWebhook', { url: `${base}/functions/v1/coach-bot`, secret_token: await secretFor(bot), allowed_updates: ['message', 'callback_query'] })
      const menu = await telegram('setMyCommands', { commands: COMMANDS.map(([command, description]) => ({ command, description })), scope: { type: 'all_private_chats' } })
      const self = await inTheGroup(Number(bot.split(':')[0]))
      return Response.json({ connected: hook.ok === true, menu: menu.ok === true, groupAdmin: self.result?.status === 'administrator', ...(self.ok ? {} : { groupProblem: self.description }) })
    } catch {
      return Response.json({ error: "Telegram couldn't be reached. Try again." }, { status: 502 })
    }
  }

  if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== (await secretFor(bot))) return Response.json({ error: 'Not from Telegram.' }, { status: 401 })
  const update = await req.json().catch(() => null)
  const tap = update?.callback_query
  const chat = (tap?.message ?? update?.message)?.chat
  const from = (tap ?? update?.message)?.from
  // From here the answer is always 200: anything else makes Telegram deliver the same message again and again.
  const done = () => new Response(null, { status: 200 })
  if (chat?.type !== 'private' || !from) return done() // silent in the group
  const say = (text, buttons) => telegram('sendMessage', { chat_id: chat.id, text, parse_mode: 'HTML', ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}) })

  // Just after waking, the database can refuse its key for about a second (see the roster function), so it is tried twice.
  const db = async (path, options = {}, again = true) => {
    const res = await fetch(`${base}/rest/v1/${path}`, { ...options, headers: { Authorization: `Bearer ${key}`, apikey: key, 'Content-Type': 'application/json', ...options.headers }, signal: wait() })
    if (res.ok) return options.method ? null : res.json()
    if (!again) throw new Error(`The database said ${res.status}`)
    await new Promise((r) => setTimeout(r, 1000))
    return db(path, options, false)
  }

  try {
    if (tap) await telegram('answerCallbackQuery', { callback_query_id: tap.id }) // stops the button's spinner
    const member = await inTheGroup(from.id)
    // "No such person in the group" comes back as an error too; any other error means the group couldn't be looked up.
    if (!member.ok && !/(user|member) not found|PARTICIPANT_ID_INVALID/i.test(member.description ?? '')) {
      console.error('The group could not be looked up:', member.description)
      await say("I can't look up the coaches' group right now. Please tell the person who sends the roster.")
      return done()
    }
    const inGroup = member.ok && (['creator', 'administrator', 'member'].includes(member.result.status) || (member.result.status === 'restricted' && member.result.is_member))
    if (!inGroup) {
      await say("This bot is for RoboThink coaches. Join the coaches' Telegram group first, then try again.")
      return done()
    }

    const [coaches, links] = await Promise.all([db('coaches?select=id,name,active,employment_type&order=name'), db(`coach_telegram?select=coach_id&telegram_id=eq.${from.id}`)])
    const active = coaches.filter((c) => c.active)
    const showWeek = async (coach, ahead) => {
      const id = addDays(currentMonday(now), ahead * 7)
      const [sent] = await db(`roster_sends?select=sent_at,roster&week_id=eq.${id}`)
      const today = new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10)
      return say(weekText(id, sent, coach, coaches, today))
    }

    // Who are you: intern or part-timer first, then only those names. A tap changes the same message.
    const kinds = [['intern', 'Intern'], ['part-timer', 'Part-timer']]
    const askKind = ['Are you an intern or a part-timer?', [kinds.map(([kind, label]) => ({ text: label, callback_data: `list:${kind}` }))]]
    const askName = (kind) => {
      const names = active.filter((c) => (c.employment_type === 'intern') === (kind === 'intern')).map((c) => ({ text: c.name, callback_data: `me:${c.id}` }))
      return ['Tap your name.', [...names.flatMap((_, i) => (i % 2 ? [] : [names.slice(i, i + 2)])), [{ text: '« Back', callback_data: 'list:' }]]]
    }

    if (tap?.data?.startsWith('list:')) {
      const kind = tap.data.slice(5)
      const [text, buttons] = kinds.some(([k]) => k === kind) ? askName(kind) : askKind
      await telegram('editMessageText', { chat_id: chat.id, message_id: tap.message.message_id, text, reply_markup: { inline_keyboard: buttons } })
      return done()
    }
    if (tap) {
      const coach = active.find((c) => `me:${c.id}` === tap.data)
      if (!coach) {
        await say('That name is no longer on the roster. Send /name to pick again.')
        return done()
      }
      await db('coach_telegram?on_conflict=telegram_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ telegram_id: from.id, coach_id: coach.id, linked_at: now.toISOString() }) })
      await say(`Hi ${safe(coach.name)}, I'll remember you.\n\n${HELP}`)
      await showWeek(coach, 0)
      return done()
    }

    const command = /^\/(\w+)/.exec((update.message.text ?? '').trim())?.[1].toLowerCase()
    const me = active.find((c) => c.id === links[0]?.coach_id)
    if (!me || command === 'name') await say(...askKind)
    else if (command === 'week' || command === 'next') await showWeek(me, command === 'next' ? 1 : 0)
    else await say(`Hi ${safe(me.name)}. Here is what I can do:\n\n${HELP}`)
  } catch {
    await say(SORRY).catch(() => {})
  }
  return done()
}
