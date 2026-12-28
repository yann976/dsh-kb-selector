import { randomUUID } from 'node:crypto'

// Deliberately exclude ask (server-side agent), resource access and all writes.
const reads = new Set([
  'list_knowledge_bases', 'list_documents', 'read_document', 'search_knowledge',
  'grep_chunks', 'wiki_search', 'wiki_index', 'wiki_read_page',
])
const pending = new WeakMap()
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)

// DSH checks guards with the batch's original signal, before execution wrappers.
// A model cannot supply that object by replaying a call ID or its JSON arguments.
export function isBridgeCall(exec) {
  const ticket = pending.get(exec.signal)
  return !!ticket && !exec.signal.aborted && exec.agent === ticket.agent &&
    exec.callId === ticket.id && exec.name === ticket.name &&
    !exec.parent && !exec.toolStep && JSON.stringify(exec.arguments) === ticket.json
}

function decode(value) {
  if (!record(value) || value.isError) throw Error('kb-invalid')
  if (Object.hasOwn(value, 'structuredContent')) {
    if (!record(value.structuredContent)) throw Error('kb-invalid')
    return value.structuredContent
  }
  const blocks = value.content
  if (!Array.isArray(blocks) || blocks.length !== 1 || blocks[0]?.type !== 'text' ||
      typeof blocks[0].text !== 'string') throw Error('kb-invalid')
  let parsed
  try { parsed = JSON.parse(blocks[0].text) } catch { throw Error('kb-invalid') }
  if (!record(parsed)) throw Error('kb-invalid')
  return parsed
}

export const validServer = s => typeof s === 'string' && /^[\w-]{1,32}$/.test(s) && !s.includes('__')

// Only inspect local declarations. Never probe a server or read its credentials.
const signatures = {
  list_knowledge_bases: {}, wiki_search:{query:'string',knowledge_base_ids:'array'},
  wiki_read_page:{knowledge_base_id:'string',slug:'string'}, wiki_index:{knowledge_base_id:'string'},
  list_documents:{knowledge_base_id:'string'}, read_document:{knowledge_id:'string'},
  search_knowledge:{query:'string',knowledge_base_ids:'array'}, grep_chunks:{query:'string',knowledge_base_ids:'array'}
}
function matches(def, tool) {
  const schema = def?.parameters
  return schema?.type === 'object' && Object.entries(signatures[tool]).every(([key,type]) => schema.properties?.[key]?.type === type)
}
export function discover(ctx, sid) {
  const agent = ctx.agents.get(sid)
  if (agent?.id !== sid) return []
  const sources = new Map()
  for (const def of ctx.tools.getAll(agent)) {
    const [,server,tool] = /^mcp__([\w-]{1,32}?)__([\w-]+)$/.exec(def.name) ?? []
    if (!validServer(server) || !reads.has(tool) || !matches(def,tool)) continue
    if (!sources.has(server)) sources.set(server,new Set())
    sources.get(server).add(tool)
  }
  return [...sources].filter(([,caps]) => caps.has('list_knowledge_bases') && (
    (caps.has('wiki_search') && caps.has('wiki_read_page')) ||
    (caps.has('list_documents') && caps.has('read_document')) || caps.has('search_knowledge') || caps.has('grep_chunks')
  )).map(([name]) => name).sort()
}

// Internal adapter only: callers must apply the session's KB scope before calling.
// Never fall back to a standalone call, another agent, or a tool's raw execute().
export async function callKB(ctx, sessionId, toolName, args, signal, server = 'KB') {
  if (signal?.aborted) throw Error('kb-aborted')
  if (!reads.has(toolName) || !record(args)) throw Error('kb-invalid')
  if (typeof sessionId !== 'string' || !sessionId) throw Error('session-unavailable')
  const agent = ctx.agents.get(sessionId)
  if (agent?.id !== sessionId) throw Error('session-unavailable')
  if (!validServer(server)) throw Error('kb-invalid')
  const name = `mcp__${server}__${toolName}`
  let available
  try { available = ctx.tools.get(name, agent) } catch { throw Error('kb-unavailable') }
  if (!available || (available.parameters && !matches(available,toolName))) throw Error('kb-unavailable')
  const id = randomUUID()
  const json = JSON.stringify(args)
  const timeout = AbortSignal.timeout(toolName === 'list_knowledge_bases' ? 15000 : 60000)
  const request = signal ? AbortSignal.any([signal, timeout]) : timeout
  pending.set(request, { agent, id, name, json })
  let batch
  try {
    batch = await ctx.tools.execute({
      agent, signal: request, calls: [{ type: 'tool-call', id, name, arguments: json }],
    })
  } catch {
    throw Error(request.aborted ? 'kb-aborted' : 'kb-failed')
  } finally {
    pending.delete(request)
  }
  if (request.aborted) throw Error('kb-aborted')
  if (ctx.agents.get(sessionId) !== agent) throw Error('session-unavailable')
  const row = batch?.results?.[0]
  if (batch?.results?.length !== 1 || row?.callId !== id || row.result?.isError !== false) {
    throw Error('kb-failed')
  }
  return decode(row.result.value)
}

export async function listKB(ctx, sessionId, signal, server = 'KB') {
  const { knowledge_bases: rows } = await callKB(ctx, sessionId, 'list_knowledge_bases', {}, signal, server)
  if (!Array.isArray(rows)) throw Error('kb-invalid')
  const ids = new Set()
  return rows.map(row => {
    const { id, name } = row ?? {}
    if (typeof id !== 'string' || !id.trim() || id.trim() !== id || ids.has(id) ||
        typeof name !== 'string' || !name.trim()) throw Error('kb-invalid')
    ids.add(id)
    return { id, name }
  })
}
