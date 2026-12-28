import test from 'node:test'
import assert from 'node:assert/strict'
import { scopedCall } from '../bundle/scope.js'

const one = { ids: ['a'], names: ['books'], mode: 'strict', revision: 4 }
const both = { ...one, ids: ['a', 'b'], names: ['books', 'notes'] }
const live = { knowledge_bases: [{ id: 'a', name: 'books' }, { id: 'b', name: 'notes' }, { id: 'c', name: 'a' }] }
const wiki = { found_kbs: { 'concept/wiki': ['a'] }, content: 'sample' }
const doc = { document: { id: 'd' }, knowledge_base: { id: 'a' }, knowledge_id: 'd' }
const list = { knowledge_base_id: 'a', documents: [{ id: 'd' }], page: 1, page_size: 100, total: 1 }

function fixture(...responses) {
  const calls = []
  const call = async (name, args) => {
    calls.push([name, structuredClone(args)])
    return responses.shift()
  }
  return { calls, call }
}

test('unsupported tools and invalid selectors never reach transport', async () => {
  const { calls, call } = fixture()
  for (const tool of ['ask','add_document','update_document','delete_document','list_knowledge_bases','constructor','toString','mcp__KB__wiki_index']) {
    await assert.rejects(scopedCall(one, tool, {}, call), /denied/)
  }
  for (const input of [null, [], [''], ['a', 'a'], ['a', 'c'], ['books'], ['A'], [' a'], ['a\u200b'], [null], new Array(1)]) {
    await assert.rejects(scopedCall(one, 'wiki_search', { query: 'x', knowledge_base_ids: input }, call), /denied/)
  }
  for (const args of [{ knowledge_base_id: 'books' }, { knowledge_base_id: '' }, { knowledge_base_id: 'c' }, { knowledge_base_id: null }, { knowledge_base_ids: ['a'] }, JSON.parse('{"__proto__":{"knowledge_base_id":"b"}}')]) {
    await assert.rejects(scopedCall(one, 'wiki_index', args, call), /denied/)
  }
  for (const ids of [[], [''], ['a','a'], undefined]) await assert.rejects(scopedCall({ ids }, 'wiki_index', {}, call))
  for (const tool of ['wiki_index','wiki_read_page','read_document','list_documents']) {
    const args = tool === 'wiki_read_page' ? { slug: 's' } : tool === 'read_document' ? { knowledge_id: 'd' } : {}
    await assert.rejects(scopedCall(both, tool, args, call), /id-required/)
  }
  assert.deepEqual(calls, [])
})

test('no name fallback after ID deletion or empty catalog; no endpoint scope leaks', async () => {
  for (const response of [null, {}, { knowledge_bases: [] }, { knowledge_bases: [{ id: 'c', name: 'a' }] }]) {
    const { calls, call } = fixture(response)
    await assert.rejects(scopedCall(one, 'wiki_index', {}, call))
    assert.deepEqual(calls, [['list_knowledge_bases', {}]])
  }
  await assert.rejects(scopedCall(one, 'wiki_index', {}, async () => { throw Error('sensitive') }), { message:'kb-call-failed' })
})

test('wiki scopes by ID, preserving query options, full scope or a strict subset', async () => {
  const { calls, call } = fixture(live, wiki, live, { found_kbs: {} }, live, wiki, live, { knowledge_base_id: 'b', groups: [] })
  assert.equal(await scopedCall(both, 'wiki_search', { query:'foo', regex:false }, call), wiki)
  assert.deepEqual(calls[1][1], { knowledge_base_ids:['a','b'], query:'foo', regex:false })
  await scopedCall(both, 'wiki_search', { knowledge_base_ids:['b'], query:'bar' }, call)
  assert.deepEqual(calls[3][1].knowledge_base_ids, ['b'])
  await scopedCall(one, 'wiki_read_page', { slug:'concept/wiki' }, call)
  assert.deepEqual(calls[5][1], { slug:'concept/wiki', knowledge_base_id:'a' })
  await scopedCall(both, 'wiki_index', { knowledge_base_id:'b' }, call)
  assert.deepEqual(calls[7][1], { knowledge_base_id:'b' })
})

test('reject foreign wiki pages, resource metadata, inconsistent lists and unstructured output', async () => {
  for (const response of [{found_kbs:{s:['a','b']}}, {found_kbs:{}}, {...wiki,resource_references:[{knowledge_base_id:'b'}]}, 'body', {content:'body'}, {isError:true}]) {
    await assert.rejects(scopedCall(one, 'wiki_read_page', { slug:'s' }, fixture(live, response).call))
  }
  await assert.rejects(scopedCall(one, 'wiki_index', {}, fixture(live, {knowledge_base_id:'b'}).call))
  await assert.rejects(scopedCall(one, 'list_documents', {}, fixture(live, {...list,knowledge_base_id:'b'}).call))
  const chunked = {...doc, chunks:[{knowledge_base:'a',knowledge_id:'d',content:'原文'}]}
  assert.equal((await scopedCall(one,'read_document',{knowledge_id:'d'},fixture(live,list,chunked).call)).chunks[0].content,'原文')
  await assert.rejects(scopedCall(one,'read_document',{knowledge_id:'d'},fixture(live,list,{...doc,chunks:[{knowledge_base:'b'}]}).call),/denied/)
  assert.equal(await scopedCall(one, 'list_documents', { keyword:'doc' }, fixture(live, list).call), list)
})

test('read_document requires list proof before retrieval; rejects malformed pages and stale membership', async () => {
  for (const page of [null, { ...list, documents:[], total:0 }, { ...list, documents:[{id:'other'}] }, { ...list, page:2 }, { ...list, total:0 }, { ...list, knowledge_base_id:'c' }]) {
    const { calls, call } = fixture(live, page, doc)
    await assert.rejects(scopedCall(one, 'read_document', { knowledge_id:'d' }, call))
    assert.deepEqual(calls.map(c=>c[0]), ['list_knowledge_bases','list_documents'])
  }
  for (const response of [{...doc,knowledge_base:{id:'b'}}, {...doc,document:{id:'wrong'}}, {...doc,chunks:[{knowledge_base_id:'b'}]}, {}]) {
    await assert.rejects(scopedCall(one, 'read_document', { knowledge_id:'d' }, fixture(live,list,response).call))
  }
})

test('read_document paginates only selected KB and removes wrapper field without mutating input', async () => {
  const first = { ...list, documents:Array.from({length:100}, (_,i)=>({id:`d-${i}`})), total:101 }
  const { calls, call } = fixture(live, first, { ...list, page:2, total:101 }, doc)
  const args = Object.freeze({ knowledge_base_id:'a', knowledge_id:'d', offset:2, query:'x' })
  assert.equal(await scopedCall(both, 'read_document', args, call), doc)
  assert.deepEqual(calls.slice(1), [
    ['list_documents',{knowledge_base_id:'a',page:1,page_size:100}],
    ['list_documents',{knowledge_base_id:'a',page:2,page_size:100}],
    ['read_document',{knowledge_id:'d',offset:2,query:'x'}],
  ])
})

test('grep and search enforce explicit scopes, hit attribution and document filters', async () => {
  const hit = { knowledge_base_id:'a', knowledge_id:'d' }
  for (const tool of ['grep_chunks','search_knowledge']) {
    const { calls, call } = fixture(live, { knowledge_base_ids:['a'], results:[hit] })
    await scopedCall(one, tool, {query:'foo'}, call)
    assert.deepEqual(calls[1], [tool,{query:'foo',knowledge_base_ids:['a']}])
    for (const row of [{}, {...hit,knowledge_base_id:'b'}]) {
      await assert.rejects(scopedCall(one, tool, {query:'x'}, fixture(live,{knowledge_base_ids:['a'],results:[row]}).call))
    }
  }
  for (const knowledge_ids of [[], ['other']]) {
    await assert.rejects(scopedCall(one, 'search_knowledge', {query:'x',knowledge_ids}, fixture(live,{knowledge_base_ids:['a'],results:[hit]}).call))
  }
})
