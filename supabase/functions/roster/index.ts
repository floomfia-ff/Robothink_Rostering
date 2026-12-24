// Roster Edge Function: weekly rosters, coach/school/base details. See README.md.
// Pinned. 'npm:...@2' re-resolves on every deploy, so a deploy that changed
// nothing in this file could change the library under it - which is exactly
// how admin sign-in broke on 20 Nov.
import { createClient } from 'npm:@supabase/supabase-js@2.119.1'
import { isRecent, recentCutoff } from './recent.js'
import { DOUBLES_RANGE, DOUBLES_TAB, RANGE, TAB, parsePlan, readDoubles } from './plan.js'
import {
  buildWeek, currentMonday, isMonday, isValidAddress, matchSchools, pendingPairs, pickFields, routeMinutes, stationQuery,
  toStored, travelMap, validateCoachFields, validateNewCoach, validateNewSchool, validateRule, validateWeek, weekShell,
} from './logic.js'

// CORS. Only our own two addresses are echoed back - it used to be '*', which
// let any page call this using a visitor's browser. The origin header is added
// at the single exit point in Deno.serve (withOrigin), so every reply gets it
// without threading `req` through json(), noContent() and fail().
//
// CORS is not authentication: a non-browser client ignores it completely. The
// admin check in handle() is the gate. This only removes the drive-by case.
const ALLOWED_ORIGINS = ['https://robothink-rostering.vercel.app', 'http://localhost:5173']
const CORS = {
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, PUT, POST, PATCH, DELETE, OPTIONS',
  'Vary': 'Origin',
}

function withOrigin(res: Response, req: Request): Response {
  const origin = req.headers.get('origin')
  if (!origin || !ALLOWED_ORIGINS.includes(origin)) return res
  const headers = new Headers(res.headers)
  headers.set('Access-Control-Allow-Origin', origin)
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}
const SCOPES = 'https://www.googleapis.com/auth/spreadsheets.readonly'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const noContent = () => new Response(null, { status: 204, headers: CORS })
const fail = (error: string, status: number) => json({ error }, status)

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

// Every query goes through here so a database error becomes a readable 500.
// deno-lint-ignore no-explicit-any
const ok = <T>({ data, error }: { data: T; error: any }): T => {
  if (error) throw new Error(error.message)
  return data
}

// ── Google auth (copied from read-lesson-plan) ──────────────────────────────
const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const textToBase64url = (text: string) => base64url(new TextEncoder().encode(text))

// Google's token lasts an hour; keep it until 5 minutes before then instead of logging in on every load.
let google: { token: string; until: number } | null = null

async function getAccessToken(credentials: { client_email: string; private_key: string }) {
  if (google && Date.now() < google.until) return google.token
  const now = Math.floor(Date.now() / 1000)
  const unsigned =
    `${textToBase64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.` +
    `${textToBase64url(JSON.stringify({
      iss: credentials.client_email, scope: SCOPES,
      aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
    }))}`
  const pem = credentials.private_key.replace(/\\n/g, '\n')
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s/g, '')
  const keyBytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey(
    'pkcs8', keyBytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'],
  )
  const signature = new Uint8Array(
    await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned)),
  )
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${base64url(signature)}`,
    }),
  })
  const data = await response.json()
  if (!data.access_token) throw new Error(`Google refused the service account: ${JSON.stringify(data).slice(0, 300)}`)
  google = { token: data.access_token, until: Date.now() + 55 * 60000 }
  return data.access_token as string
}

// Reads the plan sheet once; throws a readable message the caller turns into planError.
async function readSheet(schools: { id: number; name: string; active: boolean }[]) {
  const rawCredentials = Deno.env.get('GOOGLE_SERVICE_ACCOUNT')
  const spreadsheetId = Deno.env.get('GOOGLE_PLAN_SHEET_ID')
  if (!rawCredentials) throw new Error('GOOGLE_SERVICE_ACCOUNT is not set on this function.')
  if (!spreadsheetId) throw new Error('GOOGLE_PLAN_SHEET_ID is not set on this function.')
  const token = await getAccessToken(JSON.parse(rawCredentials))
  const get = (tab: string, range: string) => fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(`'${tab}'!${range}`)}`
    + `?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`,
    { headers: { Authorization: `Bearer ${token}` } },
  )

  // both tabs at once; a workbook without the Doubles tab is fine (no doubles recorded)
  const doublesReply = get(DOUBLES_TAB, DOUBLES_RANGE).catch(() => null)
  const response = await get(TAB, RANGE)
  const raw = await response.text()
  if (!response.ok) {
    if (response.status === 403) {
      throw new Error('Google refused access to the plan. Share the spreadsheet with the service account as Viewer - '
        + 'its address is the client_email inside GOOGLE_SERVICE_ACCOUNT.')
    }
    if (response.status === 400 && raw.includes('Unable to parse range')) {
      throw new Error(`The spreadsheet has no tab called "${TAB}".`)
    }
    throw new Error(`Google Sheets refused: ${response.status} ${raw.slice(0, 300)}`)
  }
  const rows = JSON.parse(raw).values || []

  let doubleRows: unknown[][] = []
  try {
    const dres = await doublesReply
    if (dres?.ok) doubleRows = JSON.parse(await dres.text()).values || []
  } catch { /* leave empty */ }

  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10) // Singapore date
  return matchSchools(schools, parsePlan(rows, today, readDoubles(doubleRows)))
}

// ── Data ────────────────────────────────────────────────────────────────────
const getCoaches = async () =>
  ok(await db.from('coaches').select('id,name,active,mrt_station,employment_type,can_lead,coach_level').order('name'))
const getSchools = async () =>
  ok(await db.from('schools').select('id,name,brand,class_day,active,removed_at,address,station').order('name'))
const getRules = async () =>
  ok(await db.from('roster_rules').select('id,kind,coach_id,school_id,base,days,value,active,note').order('id'))
const getSaved = async (id: string) =>
  ok(await db.from('roster_weeks').select('id,status,changed_since_publish,data,updated_at').eq('id', id).is('deleted_at', null).maybeSingle())

async function loadPlan(schools: Awaited<ReturnType<typeof getSchools>>) {
  try {
    return { plan: await readSheet(schools), planError: null as string | null }
  } catch (e) {
    return { plan: null, planError: String((e as Error).message) } // sheet trouble must not block the roster
  }
}

// ── OneMap (travel times) ───────────────────────────────────────────────────
const ONEMAP = 'https://www.onemap.gov.sg'
class OneMapError extends Error {
  constructor(message = '', public status = 0) { super(message) }
}
class OneMapLoginError extends OneMapError {}
let onemap: { token: string; until: number } | null = null

// Swaps Matin's OneMap login for a token, kept until 5 minutes before it expires.
async function onemapToken() {
  if (onemap && Date.now() < onemap.until) return onemap.token
  const email = Deno.env.get('ONEMAP_EMAIL')
  const password = Deno.env.get('ONEMAP_PASSWORD')
  if (!email || !password) throw new OneMapLoginError()
  const res = await fetch(`${ONEMAP}/api/auth/post/getToken`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  }).catch((e) => { throw new OneMapError(String(e)) })
  const data = await res.json().catch(() => ({}))
  if (!data.access_token) throw new OneMapLoginError()
  onemap = { token: data.access_token, until: Number(data.expiry_timestamp) * 1000 - 300000 || Date.now() + 1800000 }
  return onemap.token
}

async function onemapGet(path: string, retried = false): Promise<any> {
  const res = await fetch(ONEMAP + path, { headers: { Authorization: await onemapToken() } })
    .catch((e) => { throw new OneMapError(String(e)) })
  if (res.status === 401) {
    onemap = null // an expired token gets one fresh try before we blame the login
    if (!retried) return onemapGet(path, true)
    throw new OneMapLoginError()
  }
  if (!res.ok) throw new OneMapError(`${res.status} ${res.statusText}`, res.status)
  return res.json()
}

// "lat,lng" of the best match, or null when OneMap knows no such place.
async function onemapPlace(query: string) {
  const data = await onemapGet(`/api/common/elastic/search?searchVal=${encodeURIComponent(query)}&returnGeom=Y&getAddrDetails=N&pageNum=1`)
  const hit = data.results?.[0]
  return hit ? `${hit.LATITUDE},${hit.LONGITUDE}` : null
}

// Trips are timed for the next Tuesday at 2pm, a normal weekday OneMap has a timetable for.
function nextTuesday() {
  const d = new Date(Date.now() + 8 * 3600000) // Singapore date
  d.setUTCDate(d.getUTCDate() + ((9 - d.getUTCDay()) % 7 || 7))
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}-${d.getUTCFullYear()}`
}
// Minutes for the fastest trip, null when OneMap says there is none. A 4xx for one trip only marks that pair;
// a reply without a plan is an error, so a glitch is never saved as "no route".
async function onemapMinutes(from: string, to: string) {
  let reply
  try {
    reply = await onemapGet(`/api/public/routingsvc/route?start=${from}&end=${to}&routeType=pt&date=${nextTuesday()}&time=14:00:00&mode=TRANSIT&maxWalkDistance=1000&numItineraries=3`)
  } catch (e) {
    if (e instanceof OneMapError && !(e instanceof OneMapLoginError) && e.status >= 400 && e.status < 500 && e.status !== 429) return null
    throw e
  }
  if (!reply?.plan) throw new OneMapError('unexpected routing reply')
  return routeMinutes(reply)
}

async function weekFor(id: string, coaches: unknown[], schools: Awaited<ReturnType<typeof getSchools>>) {
  const { plan, planError } = await loadPlan(schools)
  const saved = await getSaved(id)
  const previous = ok(await db.from('roster_weeks').select('id,status,changed_since_publish,data')
    .lt('id', id).is('deleted_at', null).order('id', { ascending: false }).limit(1).maybeSingle())
  return buildWeek({ id, coaches, schools, plan, planError, saved, previous })
}

// ── Handler ─────────────────────────────────────────────────────────────────
// Right after the function wakes, the database can refuse its key as "JWT issued at future" for about a second
// (the two clocks differ slightly). Every query fails before anything is written, so waiting and retrying once is safe.
Deno.serve(async (req) => {
  const again = req.clone()
  const res = await handle(req)
  if (res.status !== 500 || !(await res.clone().text()).includes('issued at future')) {
    return withOrigin(res, req)
  }
  await new Promise((r) => setTimeout(r, 1000))
  return withOrigin(await handle(again), req)
})

// Who is calling. The token's signature is verified by Supabase here (not just
// decoded), and the role is read from app_metadata, which only the server can
// set - so a user cannot promote themselves.
//
// This REPLACES the old x-roster-code check. That code was read from
// VITE_ROSTER_CODE, which Vite compiles into the public JavaScript, so every
// visitor had it: anyone who found the address could read every coach's name
// and home MRT station and delete any week. The function also uses the
// service-role key, which bypasses row level security, so the code was the
// only thing in the way.
//
// Returns null when the caller is a signed-in admin, or the reply to send back.
// Asks the auth server to verify the token, by hand rather than through the
// SDK. db.auth.getUser() did this until a redeploy pulled a newer library and
// started rejecting valid admin tokens with no source change; this call is
// plain HTTP and cannot drift the same way. Returns the user, or null with the
// reason logged - never the token itself.
async function userFor(token: string) {
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')! },
  })
  if (!res.ok) {
    console.error('token rejected by auth server:', res.status, (await res.text()).slice(0, 200))
    return null
  }
  return await res.json()
}

async function refuse(req: Request): Promise<Response | null> {
  const token = req.headers.get('Authorization')?.replace('Bearer ', '')
  if (!token) return fail('Sign in to use the roster.', 401)

  const user = await userFor(token)
  if (!user) return fail('Sign in to use the roster.', 401)
  if (user.app_metadata?.role !== 'admin') return fail('Admins only.', 403)

  return null
}

async function handle(req: Request) {
  // Answered before any check, so the keep-awake ping needs no credentials and
  // never touches the database or the lesson plan sheet.
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const refused = await refuse(req)
    if (refused) return refused

    // drop the function's own name, so a test copy under another name routes the same way
    const path = new URL(req.url).pathname.replace(/^(\/functions\/v1)?\/[^/]+/, '') || '/'
    const m = req.method
    const body = m === 'GET' ? {} : await req.json().catch(() => null)
    if ((m === 'PUT' || m === 'PATCH') && (!body || typeof body !== 'object' || Array.isArray(body))) {
      return fail('Body must be a JSON object.', 400)
    }

    if (m === 'GET' && path === '/') {
      // everything at once; the lesson plan only waits for the school list
      const schoolsReply = getSchools()
      const current = currentMonday(new Date())
      const cutoff = recentCutoff(new Date())
      // only recent weeks (and the saved week just before them, for carry-over) are loaded in full; older ones are light stubs
      const [coaches, schools, bases, travelRows, rules, all, recent, before, sends, { plan, planError }] = await Promise.all([
        getCoaches(), schoolsReply, db.from('roster_bases').select('id,code,name,address').order('id').then(ok),
        db.from('travel_times').select('*').then(ok), getRules(),
        db.from('roster_weeks').select('id,status,deleted_at').order('id').then(ok),
        db.from('roster_weeks').select('id,status,changed_since_publish,data,deleted_at,updated_at').gte('id', cutoff).order('id').then(ok),
        db.from('roster_weeks').select('id,status,changed_since_publish,data').lt('id', cutoff).is('deleted_at', null)
          .order('id', { ascending: false }).limit(1).maybeSingle().then(ok),
        db.from('roster_sends').select('week_id,sent_at,roster').gte('week_id', cutoff).order('week_id').then(ok),
        schoolsReply.then(loadPlan),
      ])
      const rows = recent.filter((w) => !w.deleted_at)
      const deletedWeeks = all.filter((w) => w.deleted_at).map((w) => ({ id: w.id, label: weekShell(w.id).label }))
      const archived = all.filter((w) => !w.deleted_at && !isRecent(w.id, cutoff))
        .map((w) => ({ id: w.id, label: weekShell(w.id).label, status: w.status, archived: true }))
      const build = (id: string, saved: unknown, previous: unknown) =>
        buildWeek({ id, coaches, schools, plan, planError, saved, previous })
      const built = rows.map((row, i) => build(row.id, row, rows[i - 1] ?? before))
      if (!rows.some((w) => w.id === current)) {
        const last = rows.filter((w) => w.id < current).pop() ?? before
        built.push(build(current, null, last))
        built.sort((x, y) => x.id.localeCompare(y.id))
      }
      const weeks = [...archived, ...built]
      const sent = Object.fromEntries(sends.map((s) => [s.week_id, { at: s.sent_at, ...s.roster }]))
      return json({ coaches, schools, bases, weeks, planError, unmatchedSchools: plan?.unmatched ?? [], deletedWeeks, rules, sent, ...travelMap(travelRows, coaches, schools) })
    }

    // Works out up to `limit` missing travel times and saves each one as soon as it's known.
    if (m === 'POST' && path === '/travel-times/refresh') {
      const limit = Math.min(100, Math.max(1, Number(body?.limit) || 40))
      const [coaches, schools, rows] = await Promise.all([getCoaches(), getSchools(), db.from('travel_times').select('*').then(ok)])
      const pending = pendingPairs(coaches, schools, rows)
      const batch = pending.slice(0, limit)
      const places = new Map<string, Promise<string | null>>() // each station / postcode looked up once per call
      const place = (q: string) => places.get(q) ?? places.set(q, onemapPlace(q)).get(q)!
      let done = 0
      try {
        for (let i = 0; i < batch.length; i += 4) {
          await Promise.all(batch.slice(i, i + 4).map(async (p) => {
            const [from, to] = await Promise.all([place(stationQuery(p.from_station)), place(p.to_postcode)])
            const minutes = from && to ? await onemapMinutes(from, to) : null
            const status = !from ? 'station-not-found' : minutes === null ? 'no-route' : 'ok'
            ok(await db.from('travel_times').upsert({ ...p, minutes, status, updated_at: new Date().toISOString() }))
            done++
          }))
        }
      } catch (e) {
        if (e instanceof OneMapLoginError) return fail("OneMap didn't accept the login — check ONEMAP_EMAIL / ONEMAP_PASSWORD in Supabase.", 502)
        if (e instanceof OneMapError) return fail(`OneMap is not responding: ${e.message}. Times worked out so far are kept.`, 502)
        throw e
      }
      // the fresh times come back with the counts, so the page never has to reload the whole roster
      const saved = ok(await db.from('travel_times').select('*'))
      return json({ done, remaining: pending.length - done, total: pendingPairs(coaches, schools, []).length, ...travelMap(saved, coaches, schools) })
    }

    let r
    if ((r = path.match(/^\/weeks\/([^/]+)$/))) {
      const id = r[1]
      if (!isMonday(id)) return fail('Week id must be a Monday (YYYY-MM-DD).', 400)

      if (m === 'GET') {
        return json(await weekFor(id, await getCoaches(), await getSchools()))
      }
      if (m === 'PUT') {
        if (body.id !== id) return fail('The week in the body does not match the address.', 400)
        const coachIds = new Set<number>((await getCoaches()).map((c) => c.id))
        const problem = validateWeek(body, coachIds)
        if (problem) return fail(problem, 400)
        const saved = await getSaved(id)
        // Two people editing one week used to mean the second save silently
        // replaced the first. The client sends back the stamp it loaded; if the
        // row has moved on since, refuse rather than overwrite.
        // shortcut: a body with no updatedAt at all is a page loaded before this
        // shipped, and is let through rather than refused on every save. Drop
        // the undefined check once nobody can still be holding that bundle.
        if (body.updatedAt !== undefined && (saved?.updated_at ?? null) !== body.updatedAt) {
          return fail('Someone else saved this week while you were editing it. Reload the page, then make your change again.', 409)
        }
        const published = saved?.status === 'published'
        const updatedAt = new Date().toISOString()
        ok(await db.from('roster_weeks').upsert({
          id, status: saved?.status ?? 'draft', // only /publish changes status
          changed_since_publish: published || !!saved?.changed_since_publish,
          data: toStored(body), updated_at: updatedAt, deleted_at: null,
        }))
        return json({ updatedAt })
      }
      // hidden, not removed, so it can be restored; a week never saved has no row, which is still fine
      if (m === 'DELETE') {
        ok(await db.from('roster_weeks').update({ deleted_at: new Date().toISOString() }).eq('id', id))
        return noContent()
      }
    }

    if (m === 'POST' && (r = path.match(/^\/weeks\/([^/]+)\/restore$/))) {
      if (!isMonday(r[1])) return fail('Week id must be a Monday (YYYY-MM-DD).', 400)
      const rows = ok(await db.from('roster_weeks').update({ deleted_at: null }).eq('id', r[1]).select('id'))
      return rows.length ? noContent() : fail('No such week.', 404)
    }

    if (m === 'POST' && (r = path.match(/^\/weeks\/([^/]+)\/publish$/))) {
      if (!isMonday(r[1])) return fail('Week id must be a Monday (YYYY-MM-DD).', 400)
      const rows = ok(await db.from('roster_weeks').update({ status: 'published', changed_since_publish: false })
        .eq('id', r[1]).select('id'))
      return rows.length ? noContent() : fail('Save the week before publishing it.', 404)
    }

    // Rules (Rules tab). A PATCH is checked as the whole rule it would leave behind.
    if ((m === 'POST' && path === '/rules') || (r = path.match(/^\/rules\/(\d+)$/))) {
      const id = r ? Number(r[1]) : null
      const [rules, coaches, schools] = await Promise.all([getRules(), getCoaches(), getSchools()])
      const known = { coachIds: new Set(coaches.map((c) => c.id)), schoolIds: new Set(schools.map((s) => s.id)), rules }
      if (m === 'DELETE' && id) {
        ok(await db.from('roster_rules').delete().eq('id', id))
        return noContent()
      }
      if (m === 'POST' && !id) {
        const rule = pickFields(body ?? {}, ['kind', 'coach_id', 'school_id', 'base', 'days', 'value', 'note'])
        const problem = validateRule(rule, known)
        if (problem) return fail(problem, 400)
        return json({ id: ok(await db.from('roster_rules').insert(rule).select('id').single()).id }, 201)
      }
      if (m === 'PATCH' && id) {
        const old = rules.find((x) => x.id === id)
        if (!old) return fail('No such rule.', 404)
        const patch = pickFields(body, ['value', 'active', 'note', 'coach_id', 'school_id', 'base', 'days'])
        if (!Object.keys(patch).length) return fail('Nothing to update.', 400)
        if ('active' in patch && typeof patch.active !== 'boolean') return fail('Active must be true or false.', 400)
        const problem = validateRule({ ...old, ...patch }, known)
        if (problem) return fail(problem, 400)
        ok(await db.from('roster_rules').update(patch).eq('id', id))
        return noContent()
      }
    }

    // Add a coach or a preschool. The same two tables the feedback site's Coaches and Schools tabs write,
    // so the roster is a second way in rather than a separate list. Bases (WCP / DV) are fixed and not here.
    if (m === 'POST' && (path === '/coaches' || path === '/schools')) {
      const coaches = path === '/coaches'
      const table = coaches ? 'coaches' : 'schools'
      const fields = pickFields(body ?? {}, coaches
        ? ['name', 'mrt_station', 'employment_type', 'can_lead', 'coach_level']
        : ['name', 'brand', 'class_day', 'form_code', 'address', 'station'])
      // blank is stored as null, as it is on a PATCH
      for (const k of ['mrt_station', 'class_day', 'form_code', 'address', 'station']) {
        if (k in fields && (fields[k] === null || (typeof fields[k] === 'string' && !fields[k].trim()))) fields[k] = null
        else if (typeof fields[k] === 'string') fields[k] = fields[k].trim()
      }
      if (typeof fields.name === 'string') fields.name = fields.name.trim()
      const taken = new Set(ok(await db.from(table).select('name')).map((row: { name: string }) => row.name?.toLowerCase()))
      const problem = coaches ? validateNewCoach(fields, taken) : validateNewSchool(fields, taken)
      if (problem) return fail(problem, 400)
      const columns = coaches ? 'id,name,active,mrt_station,employment_type,can_lead,coach_level' : 'id,name,brand,class_day,active,address,station'
      if (fields.class_day) fields.class_day = String(fields.class_day).toUpperCase() // as the feedback site stores it
      return json(ok(await db.from(table).insert({ ...fields, active: true }).select(columns).single()), 201)
    }

    if (m === 'PATCH' && (r = path.match(/^\/(coaches|schools|bases)\/(\d+)$/))) {
      const [, table, id] = r
      // 'active' is how a coach or preschool is removed: hidden everywhere, not erased. Deleting the row
      // would cascade through coach_logins and roster_rules, and for a school with students or feedback the
      // foreign keys would refuse it outright. The feedback site keeps the permanent delete.
      const fields = table === 'coaches' ? pickFields(body, ['mrt_station', 'employment_type', 'can_lead', 'coach_level', 'active']) : pickFields(body, table === 'schools' ? ['address', 'station', 'active'] : ['address'])
      if ('active' in fields && typeof fields.active !== 'boolean') return fail('Active must be true or false.', 400)
      if (!Object.keys(fields).length) return fail('Nothing to update.', 400)
      // clearing an address or station is allowed: blank is stored as null
      for (const k of ['address', 'station']) if (k in fields && (fields[k] === null || (typeof fields[k] === 'string' && !fields[k].trim()))) fields[k] = null
      if (typeof fields.station === 'string') fields.station = fields.station.trim()
      const problem = table === 'coaches'
        ? validateCoachFields(fields)
        : 'station' in fields && fields.station !== null && typeof fields.station !== 'string' ? 'Station must be text.'
        : !('address' in fields) || fields.address === null || isValidAddress(fields.address) ? null : 'Address must end with a 6-digit postcode.'
      if (problem) return fail(problem, 400)
      const rows = ok(await db.from(table === 'bases' ? 'roster_bases' : table).update(fields).eq('id', Number(id)).select('id'))
      return rows.length ? noContent() : fail(`No such ${table.slice(0, -1)}.`, 404)
    }

    return fail('Not found.', 404)
  } catch (error) {
    return fail(String((error as Error)?.message || error), 500)
  }
}
