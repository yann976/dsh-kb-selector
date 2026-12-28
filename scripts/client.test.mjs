import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const code = await readFile(new URL('../bundle/client.js', import.meta.url), 'utf8')
const rows = [{id: 'a', name: '甲'}, {id: 'b', name: 'Beta'}]
const snapshot = (ids = [], revision = 0, mode = 'prefer', server = 'KB', configRevision = 0) => ({
  ids, revision, mode, configRevision, server, names:ids.map(id => rows.find(r => r.id === id)?.name ?? id),
})
const preferences = (server = 'KB', defaultMode = 'prefer', revision = 0, servers = ['KB','Other']) => ({
  server, defaultMode, revision, servers,
})
const ok = value => ({ok:true, value})
const tick = () => new Promise(resolve => setImmediate(resolve))
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }
const plain = x => JSON.parse(JSON.stringify(x))

async function setup(overrides = {}) {
  let module, contribution, slot, Entry, strings, hooks
  const calls = []
  const React = {
    createElement(type, props, ...children) { return {type, props:{...props, children:children.flat(Infinity)}} },
    useRef(initial) { return hooks.values[hooks.index++] ??= {current: initial} },
    useState(initial) {
      const {values} = hooks, i = hooks.index++
      if (!(i in values)) values[i] = initial
      return [values[i], v => { values[i] = v }]
    },
    useLayoutEffect(fn) { if (!hooks.cleanup) hooks.cleanup = fn() },
  }
  vm.runInNewContext(code, {window:{__ModuleLoader__:{load:x => {module = x}}}})
  const methods = {
    get:() => ok(snapshot()), list:() => ok(rows),
    save:(_sid, s) => ok(snapshot(s.ids, s.revision + 1, s.mode, 'KB', s.configRevision)),
    settings:() => ok(preferences()),
    configure:(_sid, c) => ok(preferences(c.server, c.defaultMode, c.revision + 1)),
    ...overrides,
  }
  const api = Object.fromEntries(Object.entries(methods).map(([key, fn]) => [key, (...args) => {
    calls.push(plain([key, ...args])); return fn(...args)
  }]))
  await module.factory(name => { assert.equal(name, 'react'); return React }).apply({
    remote:{$mount: c => {contribution = c}, kbSelector:api}, effect:fn => fn(), inject(deps, fn) { return fn(this) },
    slots:{inject:(key, fn) => {assert.equal(key,'conversation.composer.dock'); fn()}, register:(s, e) => { slot=s; Entry=e }},
    locale:{register:(_ns, locales) => { strings = locales }, bind:() => key => strings.zh[key]},
  })
  function open(sessionId='one', denied='') {
    let node = Entry({sessionId, useAccess:action => action !== denied, useDocumentPortal:() => 'portal'})
    if (!node) return null
    assert.equal(node.props.key, sessionId)
    const instance = {values:[]}
    const all = () => {
      hooks = instance; hooks.index=0
      const result = []
      function walk(n) { if(n?.props) { result.push(n); (n.props.children || []).forEach(walk) } }
      walk(node.type(node.props))
      return result
    }
    all()
    const get = label => all().find(n => n.props['aria-label'] === label)
    const click = async label => {
      const el = get(label); assert.ok(el && !el.props.disabled,label)
      await el.props.onClick(); await flush()
    }
    const choices = () => all().filter(n => n.props.type === 'checkbox')
    return {all,get,click,choices,unmount:instance.cleanup}
  }
  return {module,contribution,slot,strings,calls,open}
}

test('native Remote endpoints, session access gates and strict DTO validation', async () => {
  const {module,contribution,strings,calls,open} = await setup()
  assert.equal(module.id,'@yann/dsh-kb-selector')
  assert.equal(contribution.descriptors.length,5)
  assert.deepEqual(Object.keys(strings.zh).sort(), Object.keys(strings.en).sort())
  assert.equal(open(''), null)
  for (const d of contribution.descriptors) {
    assert.equal(d.id,`${module.id}#kbSelector/${d.method}`)
    assert.equal(open('abc',`kbSelector/${d.method}`),null)
    const wires = d.method === 'save' ? ['sessionId','selection'] : d.method === 'configure' ? ['sessionId','config'] : ['sessionId']
    assert.deepEqual(plain(d.parameters.map(x => x.wire)), wires)
    assert.throws(() => d.result.decode(d.method==='list' ? [rows[0],rows[0]]
      : d.method==='get' || d.method==='save' ? {...snapshot(['a']),names:[]} : preferences('KB','prefer',0,['KB','KB'])))
    assert.throws(() => d.parameters[0].codec.create().parse(null))
    if (d.method === 'configure') assert.throws(() => d.parameters[1].codec.create().parse({server:'KB',defaultMode:'strict'}))
    if (d.method === 'save') assert.throws(() => d.parameters[1].codec.create().parse({ids:['a'],mode:'strict',revision:0}))
  }
  assert.deepEqual(calls, [])
})

test('connection comes first, libraries second, modes stay with the session selection', async () => {
  const {open,calls}=await setup()
  const ui=open(); await flush(); assert.deepEqual(calls,[['get','one']])
  await ui.click('知识库')
  assert.equal(ui.get('知识库连接').props.value,'KB')
  assert.equal(ui.choices().length,2)
  assert.equal(ui.get('知识库优先'),undefined)
  assert.equal(ui.get('严格模式'),undefined)
  ui.choices()[0].props.onChange()
  assert.ok(ui.get('知识库优先'))
  await ui.click('严格模式')
  ui.choices()[1].props.onChange()
  await ui.click('应用')
  assert.deepEqual(calls.at(-1),['save','one',{ids:['a','b'],mode:'strict',revision:0,configRevision:0}])
  assert.ok(ui.get('甲、Beta，知识库'))
  assert.ok(!JSON.stringify(ui.all()).includes('WeKnora'))
})

test('clear checks only changes the draft; dock remove cancels the saved selection', async () => {
  const {open,calls}=await setup({get:()=>ok(snapshot(['a'],1)),save:(_sid,s)=>ok(snapshot(s.ids,s.revision+1,s.mode,'KB',s.configRevision))})
  const ui=open(); await flush(); await ui.click('甲，知识库')
  assert.ok(ui.choices()[0].props.checked)
  await ui.click('清空勾选')
  assert.equal(ui.choices()[0].props.checked,false)
  assert.equal(calls.some(c=>c[0]==='save'),false)
  await ui.click('应用')
  assert.deepEqual(calls.at(-1),['save','one',{ids:[],mode:'prefer',revision:1,configRevision:0}])
  assert.equal(ui.get('知识库').props['aria-expanded'],false)
  const second=open(); await flush()
  // The saved selection is still present in this fixture, so the dock × clears it directly.
  await second.click('取消知识库选择')
  assert.deepEqual(calls.at(-1).slice(0,3),['save','one',{ids:[],mode:'prefer',revision:1,configRevision:0}])
})

test('switching knowledge connection requires confirmation, keeps mode out of the control and preserves global default', async () => {
  let current=snapshot(['a'],1,'strict','KB',0)
  let pref=preferences('KB','prefer',0,['KB','Other'])
  const {open,calls}=await setup({
    get:()=>ok(current),settings:()=>ok(pref),
    configure:(_sid,c)=>{
      assert.deepEqual(plain(c),{server:'Other',defaultMode:'prefer',revision:0})
      pref=preferences(c.server,c.defaultMode,c.revision+1,['KB','Other'])
      current=snapshot([],0,c.defaultMode,c.server,pref.revision)
      return ok(pref)
    },
  })
  const ui=open(); await flush(); await ui.click('甲，知识库')
  assert.ok(ui.get('严格模式'))
  ui.get('知识库连接').props.onChange({target:{value:'Other'}})
  assert.equal(ui.get('严格模式'),undefined)
  assert.equal(ui.choices()[0].props.disabled,true)
  await ui.click('取消切换')
  assert.equal(ui.get('知识库连接').props.value,'KB')
  ui.get('知识库连接').props.onChange({target:{value:'Other'}})
  await ui.click('切换连接')
  assert.equal(calls.filter(c=>c[0]==='configure').length,1)
  assert.equal(ui.get('知识库连接').props.value,'Other')
  assert.ok(ui.get('知识库'))
  assert.equal(ui.get('严格模式'),undefined)
})

test('search is compact and filters only library names', async () => {
  const many=[{id:'a',name:'甲'},{id:'b',name:'Beta'},{id:'c',name:'丙'},{id:'d',name:'丁'},{id:'e',name:'戊'}]
  const {open}=await setup({list:()=>ok(many)})
  const ui=open(); await flush(); await ui.click('知识库')
  assert.equal(ui.choices().length,5)
  ui.get('筛选知识库').props.onChange({target:{value:'Beta'}})
  assert.equal(ui.choices().length,1)
  ui.get('筛选知识库').props.onChange({target:{value:'KB'}})
  assert.equal(ui.choices().length,0)
  assert.ok(JSON.stringify(ui.all()).includes('没有匹配的知识库'))
})

test('pending save blocks another view, ignores stale writes and rejects double submit', async () => {
  const pending=Promise.withResolvers(); let committed=snapshot()
  const {open,calls}=await setup({get:id => ok(id==='one' ? committed : snapshot()),save:() => pending.promise})
  const a=open(); await flush(); await a.click('知识库'); a.choices()[0].props.onChange()
  const submit=a.get('应用').props.onClick; void submit(); void submit(); a.unmount()
  const b=open('two'), next=open(); await flush()
  assert.ok(b.get('知识库')); assert.equal(next.get('知识库').props.disabled,true)
  committed=snapshot(['a'],1); pending.resolve(ok(committed)); await flush()
  assert.equal(calls.filter(c => c[0]==='save').length,1)
  assert.ok(next.get('甲，知识库')); assert.ok(!JSON.stringify(b.all()).includes('甲'))
})

test('opaque errors show only safe codes and keep actions disabled', async () => {
  const {open} = await setup({
    get:()=>({ok:false,error:{message:'kb-access-denied',code:'gateway/internal'}}),
  })
  const ui=open(); await flush(); await ui.click('知识库')
  assert.ok(JSON.stringify(ui.all()).includes('无法读取知识库选择'))
  assert.ok(JSON.stringify(ui.all()).includes('kb-access-denied'))
  assert.equal(ui.choices().length,0)
  const failed=await setup({save:()=>({ok:false,error:{message:'private-endpoint'}})})
  const a=failed.open(); await flush(); await a.click('知识库'); a.choices()[0].props.onChange(); await a.click('应用')
  assert.ok(JSON.stringify(a.all()).includes('无法保存选择'))
  assert.ok(!JSON.stringify(a.all()).includes('private-endpoint'))
  assert.ok(a.get('应用').props.disabled)
  const gone=await setup({list:()=>({ok:false,error:{message:'session-unavailable'}})})
  const b=gone.open(); await flush(); await b.click('知识库')
  assert.ok(JSON.stringify(b.all()).includes('请先打开会话'))
  assert.equal(b.choices().length,0)
})
