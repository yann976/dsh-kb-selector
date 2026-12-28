import { createRequire } from 'node:module'
import { realpathSync } from 'node:fs'
import { createSessions } from './session.js'
import { validServer } from './bridge.js'

export const inject = ['agents', 'tools', 'systemPrompt', 'storageDomain', 'typert', 'typertGateway']

const pkg = '@yann/dsh-kb-selector'
const namespace = 'kbSelector'
const codec = { mode: 'src-json' }
const invocations = ['get','list','save','settings','configure'].map(method => ({
  id: `${pkg}#${namespace}/${method}`, service: namespace, namespace, method,
  invocation: {kind:'direct'}, result: codec,
  parameters: (method === 'save' ? ['sessionId','selection'] : method === 'configure' ? ['sessionId','config'] : ['sessionId']).map(name => ({name,wire:name,source:'json',codec}))
}))

const string = { type:'string' }, integer = { type:'integer' }, strings = {type:'array', items:string}
export function makeTool(execute) {
  return {
    name:'selected_kb',
    description:'Read only the WeKnora KBs selected by the user in this session. selection: return active IDs and names. wiki_search(query,regex?,limit?) first, then wiki_read_page(slug), or wiki_index(limit?). list_documents(keyword?,page?,page_size?) then read_document(knowledge_id,offset?,limit?,query?). When multiple KBs are selected, supply knowledge_base_id for all single-library actions. Searches take optional knowledge_base_ids, default selected. Indexed libraries only: search_knowledge(query,mode?,knowledge_ids?,limit?), grep_chunks(query,limit?). A failed call is not evidence. Never bypass a denied scope.',
    parameters:{type:'object',additionalProperties:false,required:['action'],properties:{
      action:{type:'string',enum:['selection','wiki_search','wiki_read_page','wiki_index','list_documents','read_document','search_knowledge','grep_chunks']},
      knowledge_base_id:string, knowledge_base_ids:strings, query:string, slug:string, keyword:string,
      page:integer, page_size:integer, knowledge_id:string, knowledge_ids:strings, limit:integer,
      offset:integer, regex:{type:'boolean'}, mode:{type:'string',enum:['hybrid','semantic','keyword']}
    }},
    output:{schema:{type:'object'},render:(_,value)=>[{type:'text',text:JSON.stringify(value)}]},
    execute
  }
}

// Resolve the CLI's own SDK, not another copy of Cordis in the user's profile.
export function apply(ctx) {
  return mount(ctx, createRequire(realpathSync(process.argv[1])))
}

export async function mount(ctx, host) {
  const { bindTypertRemote } = host('@deepseek-ai/dsh-typert-protocol')
  const { symbols } = host('@deepseek-ai/cordis')
  const root = ctx[symbols.root] ?? ctx
  const { defineDomain, domainTable } = host('@deepseek-ai/dsh-storage-domain')
  const { z } = host('zod')
  const record = z.strictObject({
    ids:z.array(z.string().regex(/^[\w-]{1,128}$/)).max(100), names:z.array(z.string().max(256)).max(100),
    mode:z.enum(['strict','prefer']), revision:z.number().int().nonnegative(),
    server:z.string().refine(validServer).optional(), epoch:z.number().int().nonnegative().optional()
  }).refine(x => x.names.length === x.ids.length && new Set(x.ids).size === x.ids.length)
  const domain = await ctx.storageDomain.open(defineDomain({
    name:'yann_kb_selector',version:1,tables:{choices:domainTable(record)}
  }))
  ctx.effect(() => () => domain.close())
  const prefs = await ctx.storageDomain.open(defineDomain({name:'yann_kb_prefs',version:1,tables:{
    bindings:domainTable(z.strictObject({server:z.string().refine(validServer),defaultMode:z.enum(['strict','prefer']),
      revision:z.number().int().nonnegative(), epoch:z.number().int().nonnegative()}))
  }}))
  const state = createSessions(ctx, domain.table('choices'), prefs.table('bindings'))
  ctx.effect(() => async () => { await state.close(); await prefs.close() })
  // The Gateway resolves direct Remote methods on its own Context. Publish this
  // service at the composition root so a sibling Gateway can always reach it;
  // the owning plugin effect withdraws it during recomposition or unload.
  const selector = {
    get: sessionId => state.get(sessionId),
    list: sessionId => state.list(sessionId),
    save: (sessionId, selection) => state.save(sessionId, selection),
    settings: sessionId => state.settings(sessionId),
    configure: (sessionId, config) => state.configure(sessionId, config),
  }
  selector.typertRemote = bindTypertRemote(selector, namespace)
  ctx.effect(() => root.provide(namespace, selector))
  ctx.typert.register({package:pkg,face:'host',schemas:[],model:{services:[],events:[],objects:[]},invocations})
  ctx.tools.guard(state.guard)
  ctx.tools.register(makeTool(state.execute))
  ctx.systemPrompt.section({name:'yann-kb-selector',order:855,interpolate:false,text:state.prompt})
}
