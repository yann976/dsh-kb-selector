// WeKnora 0.9.3 internal/mcpserver: use structuredContent, never rendered text.
const fields = new Map([
  ['wiki_search', ['knowledge_base_ids', 'query', 'regex', 'limit']],
  ['grep_chunks', ['knowledge_base_ids', 'query', 'limit']],
  ['search_knowledge', ['knowledge_base_ids', 'query', 'mode', 'limit', 'knowledge_ids']],
  ['wiki_index', ['knowledge_base_id', 'limit']],
  ['wiki_read_page', ['knowledge_base_id', 'slug']],
  ['list_documents', ['knowledge_base_id', 'keyword', 'page', 'page_size']],
  ['read_document', ['knowledge_base_id', 'knowledge_id', 'offset', 'limit', 'query']],
])

function check(ok, reason = 'kb-scope-denied') {
  if (!ok) throw new Error(reason)
}

const record = x => x != null && typeof x === 'object' &&
  (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null) && !Array.isArray(x)
const id = x => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(x)
const text = x => typeof x === 'string' && x.trim().length > 0
const integer = x => Number.isSafeInteger(x) && x >= 0

function ids(value) {
  check(Array.isArray(value) && value.length > 0)
  const copy = [...value]
  check(copy.every(id) && new Set(copy).size === copy.length)
  return copy
}

function prepare(selected, tool, input) {
  const keys = fields.get(tool)
  check(keys && record(input))
  const args = { ...input }
  check(Object.keys(args).every(k => keys.includes(k)))
  for (const k of ['page', 'page_size', 'limit', 'offset']) {
    if (Object.hasOwn(args, k)) check(integer(args[k]) && (k === 'offset' || args[k] > 0))
  }
  if (keys.includes('query') && tool !== 'read_document') check(text(args.query))
  if (keys.includes('slug')) check(text(args.slug))
  if (keys.includes('knowledge_id')) check(id(args.knowledge_id))
  for (const k of ['query', 'keyword']) if (Object.hasOwn(args, k)) check(typeof args[k] === 'string')
  if (Object.hasOwn(args, 'regex')) check(typeof args.regex === 'boolean')
  if (Object.hasOwn(args, 'mode')) check(['semantic', 'keyword', 'hybrid'].includes(args.mode))
  if (Object.hasOwn(args, 'knowledge_ids')) {
    args.knowledge_ids = ids(args.knowledge_ids)
    check(args.knowledge_ids.length <= 100)
  }

  // An absent/empty selector at the endpoint means *every* accessible KB.
  if (keys.includes('knowledge_base_ids')) {
    const scope = Object.hasOwn(args, 'knowledge_base_ids') ? ids(args.knowledge_base_ids) : selected
    check(scope.every(k => selected.includes(k)))
    args.knowledge_base_ids = [...scope]
    return { args, scope }
  }
  if (!Object.hasOwn(args, 'knowledge_base_id')) {
    check(selected.length === 1, 'kb-id-required')
    args.knowledge_base_id = selected[0]
  }
  check(selected.includes(args.knowledge_base_id))
  return { args, scope: [args.knowledge_base_id] }
}

function checkList(result, kb) {
  check(result.knowledge_base_id === kb && Array.isArray(result.documents))
  check(result.documents.every(doc => id(doc?.id)))
}

// read_document itself checks only the endpoint, not the session. Prove
// membership before asking for text. Bound work; never fall back to a blind read.
async function proveDocument(run, kb, doc) {
  const size = 100
  for (let page = 1; page <= 50; page++) {
    const list = await run('list_documents', { knowledge_base_id: kb, page, page_size: size })
    checkList(list, kb)
    check(list.page === page && list.page_size === size && integer(list.total))
    const count = list.documents.length
    check(count > 0 && count <= size && (page - 1) * size + count <= list.total)
    if (list.documents.some(row => row.id === doc)) return
    if (count < size || page * size >= list.total) break
  }
  throw new Error('kb-document-unverified')
}

// Check explicit scope metadata including nested chunks, fallback hits and
// resource references. Do not parse IDs from user-controlled prose.
function checkMetadata(value, scope, depth = 0) {
  if (!value || typeof value !== 'object') return
  check(depth < 48)
  for (const [key, item] of Object.entries(value)) {
    if (key === 'knowledge_base_id' || key === 'kb_id') check(scope.includes(item))
    if (key === 'knowledge_base_ids') check(ids(item).every(k => scope.includes(k)))
    if (key === 'knowledge_base') check(scope.includes(typeof item === 'string' ? item : item?.id))
    if (key === 'found_kbs' || key === 'ambiguous_slugs') {
      check(record(item))
      for (const list of Object.values(item)) {
        check(Array.isArray(list) && list.length && list.every(k => scope.includes(k)))
      }
      continue // Slugs are arbitrary keys, not metadata fields.
    }
    checkMetadata(item, scope, depth + 1)
  }
}

export async function scopedCall(selection, toolName, args, call) {
  const { args: request, scope } = prepare(ids(selection?.ids), toolName, args)
  async function run(name, payload) {
    let result
    try { result = await call(name, payload) }
    catch { throw new Error('kb-call-failed') } // upstream errors may contain out-of-scope data
    check(record(result) && !result.isError && !result.error, 'kb-invalid-result')
    if (name !== 'list_knowledge_bases') checkMetadata(result, scope)
    return result
  }

  // matchKnowledgeBase tries ID, then case-insensitive name. A stale selected
  // ID must not resolve to another KB whose name happens to equal that ID.
  const { knowledge_bases: live } = await run('list_knowledge_bases', {})
  check(Array.isArray(live) && scope.every(k => live.some(row => row?.id === k)), 'kb-scope-stale')
  const kb = scope[0]
  if (toolName === 'read_document') {
    await proveDocument(run, kb, request.knowledge_id)
    delete request.knowledge_base_id // wrapper-only; not accepted by upstream
  }
  const result = await run(toolName, request)
  switch (toolName) {
    case 'list_documents': checkList(result, kb); break
    case 'read_document':
      check(result.knowledge_base?.id === kb && result.document?.id === request.knowledge_id)
      if (Object.hasOwn(result, 'knowledge_id')) check(result.knowledge_id === request.knowledge_id)
      break
    case 'wiki_index': check(result.knowledge_base_id === kb); break
    case 'wiki_search':
    case 'wiki_read_page':
      check(record(result.found_kbs))
      if (toolName === 'wiki_read_page') check(Object.keys(result.found_kbs).length > 0)
      break
    case 'grep_chunks':
    case 'search_knowledge':
      check(Array.isArray(result.knowledge_base_ids) && Array.isArray(result.results))
      for (const hit of result.results) {
        check(scope.includes(hit?.knowledge_base_id))
        if (request.knowledge_ids) check(request.knowledge_ids.includes(hit.knowledge_id))
      }
  }
  return result
}
