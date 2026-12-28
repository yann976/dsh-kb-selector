import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { callKB, isBridgeCall, listKB } from '../bundle/bridge.js'

const bases = { knowledge_bases: [{ id: 'a', name: '医学', description: 'not sent to UI' }], total: 1 }
const value = { structuredContent: bases, content: [{ type: 'text', text: 'rendered markdown' }] }
function fixture(run = () => value) {
  const agent = { id: 's' }, calls = []
  const ctx = { agents: { get: id => id === 's' ? agent : undefined }, tools: {
    get: (name, scope) => scope === agent && name.startsWith('mcp__KB__'),
    async execute(input) {
      const { calls: [block], signal } = input
      const exec = { agent: input.agent, callId: block.id, name: block.name, arguments: JSON.parse(block.arguments), signal }
      calls.push(exec)
      const output = await run(exec, input)
      return { results: [{ callId: block.id, result: { isError: false, value: output } }] }
    },
  } }
  return { ctx, agent, calls }
}

test('bridge: existing scoped entry only; structured data wins and list strips extra fields', async () => {
  const { ctx, calls } = fixture()
  assert.deepEqual(await listKB(ctx, 's'), [{ id: 'a', name: '医学' }])
  assert.equal(calls[0].name, 'mcp__KB__list_knowledge_bases')
  assert.deepEqual(calls[0].arguments, {})
  assert.deepEqual(await callKB(ctx, 's', 'list_knowledge_bases', {}), bases)
  const page = { knowledge_base_id: 'a', chunks: [{ content: 'test' }] }
  const doc = fixture(() => ({ ...value, structuredContent: page }))
  assert.deepEqual(await callKB(doc.ctx, 's', 'read_document', { knowledge_id: 'd' }), page)
  const text = fixture(() => ({ content: [{ type: 'text', text: '{"knowledge_bases":[]}' }] }))
  assert.deepEqual(await listKB(text.ctx, 's'), [])
})

test('bridge: ticket bound to signal, agent, exact call and arguments until settlement', async () => {
  const controller = new AbortController()
  const { ctx, calls } = fixture(exec => {
    assert.notEqual(exec.signal, controller.signal)
    assert.equal(isBridgeCall(exec), true)
    for (const change of [{ agent: { id: 's' } }, { callId: 'model' }, { name: 'mcp__KB__ask' },
      { arguments: {} }, { signal: controller.signal }, { parent: {} }, { toolStep: {} }]) {
      assert.equal(isBridgeCall({ ...exec, ...change }), false)
    }
    return value
  })
  await Promise.all(['a','b'].map(id => callKB(ctx, 's', 'wiki_index', { knowledge_base_id: id }, controller.signal)))
  assert.notEqual(calls[0].signal, calls[1].signal)
  for (const exec of calls) assert.equal(isBridgeCall(exec), false)
})

test('bridge: no writes, ask, missing scope, unscoped fallback or stale responses', async () => {
  const { ctx, calls } = fixture()
  for (const tool of ['ask', 'add_document', 'update_document', 'delete_document', 'mcp__KB__wiki_search']) {
    await assert.rejects(callKB(ctx, 's', tool, {}), /kb-invalid/)
  }
  await assert.rejects(listKB(ctx, 'gone'), /session-unavailable/)
  ctx.tools.get = () => undefined
  await assert.rejects(listKB(ctx, 's'), /kb-unavailable/)
  assert.equal(calls.length, 0)
  const stale = fixture(() => { stale.ctx.agents.get = () => ({ id: 's' }); return value })
  await assert.rejects(listKB(stale.ctx, 's'), /session-unavailable/)
})

test('bridge: suppress backend errors and reject malformed or ambiguous responses', async () => {
  const { ctx, calls } = fixture(() => { throw Error('private upstream message') })
  await assert.rejects(listKB(ctx, 's'), { message: 'kb-failed' })
  assert.equal(isBridgeCall(calls[0]), false)
  ctx.tools.execute = async ({ calls: [block] }) => ({ results: [{ callId: block.id, result: { isError: true, value } }] })
  await assert.rejects(listKB(ctx, 's'), /kb-failed/)
  for (const bad of [{ ...value, structuredContent: null }, { content: [] }, { content: [{ type: 'text', text: 'oops' }] },
    { structuredContent: { knowledge_bases: [...bases.knowledge_bases, ...bases.knowledge_bases] } },
    { structuredContent: { knowledge_bases: [null] } }, { structuredContent: {} }]) {
    await assert.rejects(listKB(fixture(() => bad).ctx, 's'), /kb-invalid/)
  }
})

test('bridge: cancellation is propagated and invalidates a pending ticket', async () => {
  const ctrl = new AbortController()
  const { ctx, calls } = fixture(exec => {
    ctrl.abort(); assert.equal(exec.signal.aborted, true); assert.equal(isBridgeCall(exec), false)
    return value
  })
  await assert.rejects(listKB(ctx, 's', ctrl.signal), /kb-aborted/)
  await assert.rejects(listKB(ctx, 's', ctrl.signal), /kb-aborted/)
  assert.equal(calls.length, 1)
})

test('bridge: real DSH nested pipeline supports scoped ticket, rejects direct invocation',
  { skip: !process.env.DSH_INSTALL_DIR, timeout: 4000 }, async () => {
    const resolve = createRequire(`${process.env.DSH_INSTALL_DIR}/package.json`).resolve
    const { ToolExecutionPipeline, executeToolBatch } = await import(resolve('@deepseek-ai/dsh-tools/pipeline'))
    const { ctx, agent } = fixture()
    ctx.waterfall = (...args) => args.at(-1)()
    ctx.events = { dispatch: () => [] }
    ctx.logger = { warn: () => {} }
    const inner = 'mcp__KB__list_knowledge_bases'
    ctx.tools.checkGuards = exec => exec.name === inner && !isBridgeCall(exec) ? { reason: 'blocked' } : undefined
    const tools = [inner, 'selector'].map(name => ({ name, parameters: { type: 'object' }, output: { schema: {}, render: () => [] },
      execute: async (_, exec) => name === inner ? value : { rows: await listKB(ctx, exec.agent.id, exec.signal) },
    }))
    const get = name => tools.find(tool => tool.name === name)
    ctx.tools.get = get
    ctx.tools.execute = input => executeToolBatch(input, new ToolExecutionPipeline(ctx, { get }))
    const run = async name => (await ctx.tools.execute({ agent, signal: new AbortController().signal,
      calls: [{ type: 'tool-call', name, id: 'model-call', arguments: '{}' }],
    })).results[0].result
    assert.equal((await run(inner)).isError, true)
    const result = await run('selector')
    assert.equal(result.isError, false, result.error?.message)
    assert.deepEqual(result.value.rows, [{ id: 'a', name: '医学' }])
  })
