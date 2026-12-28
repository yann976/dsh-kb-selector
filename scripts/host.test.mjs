import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {runInNewContext} from 'node:vm'
import {mount} from '../bundle/index.js'
import {createSessions} from '../bundle/session.js'
import {discover,validServer} from '../bundle/bridge.js'

const a={id:'session-a'}, b={id:'session-b'}
const kbTools = {
  list_knowledge_bases:{},
  wiki_search:{query:'string',knowledge_base_ids:'array'},
  wiki_read_page:{slug:'string',knowledge_base_id:'string'},
  list_documents:{knowledge_base_id:'string'},
  read_document:{knowledge_id:'string'},
}
const signature = properties => Object.fromEntries(Object.entries(properties).map(([key,type]) => [key,{type}]))
const definitions = [
  ...Object.entries(kbTools).map(([tool,properties]) => ({name:`mcp__KB__${tool}`,parameters:{type:'object',properties:signature(properties)}})),
  {name:'mcp__Other__list_knowledge_bases',parameters:{type:'object',properties:{}}},
  {name:'mcp__Other__search_knowledge',parameters:{type:'object',properties:{query:{type:'string'},knowledge_base_ids:{type:'array'}}}},
  {name:'mcp__GitHub__list_issues',parameters:{type:'object',properties:{}}},
  {name:'mcp__Incomplete__list_knowledge_bases',parameters:{type:'object',properties:{}}},
  {name:'mcp__KB__add_document',parameters:{type:'object',properties:{knowledge_base_id:{type:'string'}}}},
]
const catalogs = {
  KB:[{id:'first',name:'First'},{id:'second',name:'Second'}],
  Other:[{id:'other-first',name:'Other First'},{id:'other-second',name:'Other Second'}],
}
function memory() {
  const values = new Map()
  return {get:k => values.get(k), put:async(k,v) => values.set(k,structuredClone(v))}
}
function fixture(options = {}) {
  const requests = []
  const ctx = {
    emit(){}, agents:{get:id => [a,b].find(x => x.id === id)},
    tools:{
      getAll:() => options.definitions ?? definitions,
      get:name => (options.definitions ?? definitions).find(d => d.name === name),
      async execute({agent,calls:[call]}){
        const args = JSON.parse(call.arguments)
        requests.push([call.name,args,agent.id])
        const [,server,toolName] = /^mcp__([\w-]+)__([\w-]+)$/.exec(call.name) ?? []
        assert.ok(server && toolName)
        const value = toolName === 'list_knowledge_bases'
          ? {knowledge_bases:catalogs[server] ?? []} : await ctx.read(server,args)
        return {results:[{callId:call.id,result:{isError:false,value:{structuredContent:value}}}]}
      },
    },
    read:async() => ({found_kbs:{},content:'empty'}),
  }
  const choices = memory(), bindings = memory()
  return {ctx,choices,bindings,requests,state:createSessions(ctx,choices,bindings)}
}
const saved = (ids, revision, configRevision, mode='strict') => ({ids,mode,revision,configRevision})

test('capability discovery only includes complete compatible MCP servers', () => {
  const {ctx,state} = fixture()
  assert.deepEqual(discover(ctx,a.id),['KB','Other'])
  assert.equal(validServer('KB'),true)
  assert.equal(validServer('bad__name'),false)
  const onlyGithub = fixture({definitions:definitions.filter(d => d.name.startsWith('mcp__GitHub__'))}).state
  assert.deepEqual(onlyGithub.settings(a.id).servers,[])
  assert.deepEqual(state.settings(a.id),{server:'KB',defaultMode:'prefer',revision:0,epoch:0,servers:['KB','Other']})
})

test('separate sessions, durable revisions, strict prompt and offline default mode',async()=>{
  const {state,ctx,requests} = fixture()
  const [first,second] = await Promise.allSettled([
    state.save(a.id,saved(['first'],0,0)), state.save(a.id,saved(['first'],0,0)),
  ])
  assert.equal(first.status,'fulfilled')
  assert.equal(second.reason.message,'kb-conflict')
  assert.equal(state.get(a.id).revision,1)
  assert.equal(state.get(b.id).revision,0)
  assert.match(state.prompt({session:a}),/Strict/);assert.doesNotMatch(state.prompt({session:b}),/first/)
  await state.execute({action:'wiki_search',query:'test'},{agent:a,signal:new AbortController().signal})
  assert.equal(requests.at(-1)[0],'mcp__KB__wiki_search')
  assert.deepEqual(requests.at(-1)[1].knowledge_base_ids,['first'])
  // Changing the default does not alter an existing selection's mode.
  await state.configure(a.id,{server:'KB',defaultMode:'strict',revision:0})
  assert.equal(state.get(a.id).mode,'strict')
  assert.equal(state.get(a.id).configRevision,1)
  // An empty session follows the default and needs no network while offline.
  ctx.tools.getAll = () => { throw Error('offline') }
  await state.configure(b.id,{server:'KB',defaultMode:'prefer',revision:1})
  assert.equal(state.get(b.id).mode,'prefer')
  await assert.rejects(state.configure(b.id,{server:'Other',defaultMode:'prefer',revision:2}),/kb-server-unavailable/)
  await state.save(a.id,saved([],1,2,'strict'))
  assert.equal(state.get(a.id).mode,'prefer')
  assert.deepEqual(state.get(a.id).ids,[])
  await assert.rejects(state.execute({action:'wiki_index'},{agent:a}),/not-selected/)
  await state.close()
})

test('legacy KB choices stay valid, while switching connections invalidates all old selections',async()=>{
  const {state,ctx,choices,requests} = fixture()
  await choices.put(a.id,{ids:['first'],names:['First'],mode:'strict',revision:7})
  assert.deepEqual(state.get(a.id),{ids:['first'],names:['First'],mode:'strict',revision:7,configRevision:0,server:'KB'})
  await assert.rejects(state.save(a.id,saved(['second'],7,99)),/kb-conflict/)
  const started = Promise.withResolvers(), reading = Promise.withResolvers()
  ctx.read = (server,args) => {
    assert.equal(server,'KB');started.resolve();return reading.promise
  }
  const query = state.execute({action:'wiki_search',query:'old'},{agent:a,signal:new AbortController().signal})
  await started.promise
  const next = await state.configure(a.id,{server:'Other',defaultMode:'strict',revision:0})
  assert.equal(next.server,'Other');assert.equal(next.epoch,1)
  reading.resolve({found_kbs:{},content:'old'})
  await assert.rejects(query)
  assert.deepEqual(state.get(a.id),{ids:[],names:[],mode:'strict',revision:7,configRevision:1,server:'Other'})
  await assert.rejects(state.save(a.id,saved(['first'],7,0)),/kb-conflict/)
  await state.save(a.id,saved(['other-first'],7,1))
  ctx.read = async()=>({knowledge_base_ids:['other-first'],results:[]})
  await state.execute({action:'search_knowledge',query:'new',mode:'keyword'},{agent:a,signal:new AbortController().signal})
  assert.equal(requests.at(-1)[0],'mcp__Other__search_knowledge')
  assert.deepEqual(requests.at(-1)[1].knowledge_base_ids,['other-first'])
  // Catalog names are revalidated, and a server detected flag is required for switch.
  await assert.rejects(state.save(a.id,saved(['fake'],8,1)),/kb-scope-stale/)
  await assert.rejects(state.configure(a.id,{server:'GitHub',defaultMode:'prefer',revision:1}),/kb-server-unavailable/)
  await assert.rejects(state.configure(a.id,{server:'Other',defaultMode:'strict',revision:0}),/kb-conflict/)
  await state.close()
})

test('dynamic guard blocks direct tools on compatible servers, but not unrelated MCP',()=>{
  const {state}=fixture()
  for (const name of [
    'mcp__KB__wiki_search','mcp__KB__add_document','mcp__Other__search_knowledge',
  ]) assert.ok(state.guard({name,arguments:{},agent:a}),name)
  for (const name of ['read_mcp_resource','list_mcp_resources','list_mcp_resource_templates']) {
    assert.ok(state.guard({name,arguments:{server:'KB'}}),name)
    assert.ok(state.guard({name,arguments:{}}),name)
  }
  assert.equal(state.guard({name:'mcp__Incomplete__list_knowledge_bases',arguments:{},agent:a}),undefined)
  assert.ok(state.guard({name:'mcp__KB__add_document',arguments:{}}))
  for (const name of ['mcp__GitHub__list_issues','read_mcp_resource']) {
    assert.equal(state.guard({name,arguments:{server:'GitHub'}}),undefined)
  }
  assert.equal(state.guard({name:'selected_kb',arguments:{action:'wiki_search'}}),undefined)
})

test('installed SDK: real gateway, durable JSON storage, saved config and owner isolation',async t=>{
  const host = createRequire(join(process.env.DSH_INSTALL_DIR,'package.json'))
  const sdk = k => host('@deepseek-ai/dsh-' + k)
  const {Context} = host('@deepseek-ai/cordis')
  const dir = await mkdtemp(join(tmpdir(),'kb-host-'))
  t.after(async()=>{assert.equal(dirname(dir),tmpdir());assert.match(dir.split('/').at(-1),/^kb-host-[a-zA-Z0-9]{6}$/);await rm(dir,{recursive:true,force:true})})
  async function boot(){
    const c = new Context()
    c.provide('systemPrompt',{tools(){},section(){}})
    const tools = new (sdk('tools').ToolsService)(c)
    new (sdk('typert-registry').TypertRegistry)(c)
    const {ctx} = fixture()
    c.provide('agents',ctx.agents);tools.get = ctx.tools.get;tools.execute = ctx.tools.execute;tools.getAll = ctx.tools.getAll
    const gateway = new (sdk('api-gateway').TypertGatewayService)(c,{})
    new (sdk('storage').Storage)(c)
    sdk('storage-json').apply(c,{root:dir})
    const storage = new (sdk('storage-domain').DomainFacility)(c,{backend:'json'})
    c.provide('storageDomain',storage);await mount(c,host)
    const invoke = (method,args,kind='owner') => gateway.invoke({
      namespace:'kbSelector',method,args:{sessionId:a.id,...args},
      peer:{principal:{kind},ctx:c,signal:new AbortController().signal},
    })
    const client = new Context()
    new (sdk('typert-registry').TypertRegistry)(client)
    client.provide('connection',{interactions:'none',rpc:{open(){},async call(prefix,endpoint,payload){
      assert.equal(prefix,'/api');return {ok:true,value:await invoke(endpoint.split('/')[1],payload.args)}
    }}})
    sdk('api-gateway/client').apply(client)
    let plugin
    runInNewContext(await readFile(new URL('../bundle/client.js',import.meta.url),'utf8'),
      {window:{__ModuleLoader__:{load(x){plugin=x.factory(()=>({}))}}}})
    client.provide('locale',{register(){return ()=> {}},bind(){return k=>k}})
    client.provide('slots',{inject(){}})
    await plugin.apply(client)
    const injected = await new Promise((resolve,reject) => {
      client.inject(['remote:kbSelector'], scope => {
        scope.remote.kbSelector.get(a.id).then(resolve,reject)
      })
    })
    assert.equal(injected.ok,true,injected.error?.message)
    return {invoke,remote:client.remote.kbSelector,close:()=>storage.closeAll()}
  }
  const first = await boot()
  assert.deepEqual(await first.invoke('get'),{ids:[],names:[],mode:'prefer',revision:0,configRevision:0,server:'KB'})
  await assert.rejects(first.invoke('get',{},'guest'))
  const rows = await first.remote.list(a.id)
  assert.equal(rows.ok,true,rows.error?.message);assert.equal(rows.value.length,2)
  const settings = await first.remote.settings(a.id)
  assert.equal(settings.ok,true,settings.error?.message);assert.deepEqual(JSON.parse(JSON.stringify(settings.value.servers)),['KB','Other'])
  const configured = await first.remote.configure(a.id,{server:'Other',defaultMode:'strict',revision:0})
  assert.equal(configured.ok,true,configured.error?.message);assert.equal(configured.value.revision,1)
  await first.close()
  const second = await boot()
  assert.deepEqual(await second.invoke('get'),{ids:[],names:[],mode:'strict',revision:0,configRevision:1,server:'Other'})
  assert.equal((await second.invoke('settings')).server,'Other')
  await second.close()
})

test('installed SDK: real ToolsService allows only the scoped internal bridge and blocks direct KB calls',async()=>{
  const host=createRequire(join(process.env.DSH_INSTALL_DIR,'package.json'))
  const {Context}=host('@deepseek-ai/cordis')
  const c=new Context()
  c.provide('systemPrompt',{tools(){},section(){}})
  const tools=new (host('@deepseek-ai/dsh-tools').ToolsService)(c)
  host('@deepseek-ai/dsh-tool-registry-native').apply(c,{})
  const agent={id:'scope-session'}
  c.provide('agents',{get:id=>id===agent.id?agent:undefined})
  tools.register({
    name:'mcp__KB__list_knowledge_bases',description:'list',parameters:{type:'object',properties:{}},
    output:{schema:{type:'object'},render(){return []}},
    execute:async()=>({content:[{type:'text',text:'{}'}],structuredContent:{knowledge_bases:catalogs.KB}}),
  })
  const state=createSessions(c,memory(),memory())
  tools.guard(state.guard)
  try {
    assert.deepEqual(await state.list(agent.id),[{id:'first',name:'First'},{id:'second',name:'Second'}])
    const direct=await tools.execute({agent,signal:new AbortController().signal,
      calls:[{type:'tool-call',id:'direct-call',name:'mcp__KB__list_knowledge_bases',arguments:'{}'}]})
    assert.equal(direct.results[0].result.isError,true)
    assert.match(direct.results[0].result.error.message,/Use selected_kb/)
  } finally { await state.close() }
})
