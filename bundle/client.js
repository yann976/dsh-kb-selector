window.__ModuleLoader__.load({
  id: '@yann/dsh-kb-selector',
  factory(require) {
    const React = require('react')
    const {createElement: h, useState, useRef, useLayoutEffect} = React
    const pkg = '@yann/dsh-kb-selector'
    const slot = 'conversation.composer.dock'
    const ns = 'kbSelector'
    const messages = {
      zh: {
        kb: '知识库', title: '知识库', connection: '知识库连接', libraries: '知识库',
        search: '筛选知识库', clear: '清空勾选', cancel: '取消', apply: '应用',
        saving: '保存中', loading: '加载中', switching: '切换中', close: '关闭', refresh: '刷新',
        remove: '取消知识库选择', notDetected: '未检测到', unknown: '未知',
        prefer: '知识库优先', strict: '严格模式',
        preferHint: '优先查所选知识库，允许补充一般知识。',
        strictHint: '仅依据所选知识库回答，资料不足时说明。',
        switchConfirm: '切换连接后，所有会话的现有选库将失效。',
        switchAction: '切换连接', switchCancel: '取消切换', noMatch: '没有匹配的知识库', empty: '当前连接下没有可用知识库',
        loadError: '无法读取知识库选择，请刷新重试。',
        saveError: '无法保存选择，请刷新后重试。',
        configError: '无法切换连接，请刷新后重试。',
        openSession: '请先打开会话再试。', stale: '不可用',
      },
      en: {
        kb: 'Knowledge', title: 'Knowledge', connection: 'Knowledge connection', libraries: 'Libraries',
        search: 'Filter libraries', clear: 'Clear checks', cancel: 'Cancel', apply: 'Apply',
        saving: 'Saving', loading: 'Loading', switching: 'Switching', close: 'Close', refresh: 'Refresh',
        remove: 'Clear knowledge selection', notDetected: 'Not detected', unknown: 'Unknown',
        prefer: 'Prefer library', strict: 'Strict',
        preferHint: 'Use selected libraries first; general knowledge may supplement.',
        strictHint: 'Answer only from selected libraries; state when evidence is missing.',
        switchConfirm: 'Switching connection clears existing selections in every chat.',
        switchAction: 'Switch', switchCancel: 'Cancel switch', noMatch: 'No matching libraries', empty: 'No libraries available on this connection',
        loadError: 'Cannot read the knowledge selection. Refresh and try again.',
        saveError: 'Cannot save the selection. Refresh and try again.',
        configError: 'Cannot switch connections. Refresh and try again.',
        openSession: 'Open a chat first.', stale: 'Unavailable',
      },
    }

    const check = ok => { if (!ok) throw Error('invalid-response') }
    const text = v => typeof v === 'string' && v.trim() !== ''
    const version = v => Number.isSafeInteger(v) && v >= 0
    const serverName = v => typeof v === 'string' && /^[\w-]{1,32}$/.test(v) && !v.includes('__')
    function config(x) {
      check(serverName(x?.server) && ['prefer','strict'].includes(x.defaultMode) && version(x.revision))
      return {server:x.server, defaultMode:x.defaultMode, revision:x.revision}
    }
    function settings(x) {
      const data = config(x)
      check(Array.isArray(x.servers) && x.servers.every(serverName) && new Set(x.servers).size === x.servers.length)
      return {...data, servers:[...x.servers]}
    }
    function selection(x) {
      check(Array.isArray(x?.ids) && x.ids.length <= 100 && x.ids.every(text) && new Set(x.ids).size === x.ids.length)
      check(['prefer', 'strict'].includes(x.mode) && version(x.revision) && version(x.configRevision))
      return {ids:[...x.ids], mode:x.mode, revision:x.revision, configRevision:x.configRevision}
    }
    function snapshot(x) {
      const data = selection(x)
      check(Array.isArray(x.names) && x.names.every(text) && data.ids.length === x.names.length)
      check(serverName(x.server))
      return {...data, names:[...x.names], server:x.server}
    }
    function catalog(rows) {
      check(Array.isArray(rows) && rows.every(row => text(row?.id) && text(row.name)))
      check(new Set(rows.map(row => row.id)).size === rows.length)
      return rows.map(({id, name}) => ({id, name}))
    }
    function codec(typeSymbol, parse) {
      return {mode:'strict', typeSymbol, create:() => ({parse}), decode:parse}
    }
    function errorCode(error) {
      for (const value of [error?.message, error?.code]) {
        if (typeof value === 'string' && /^(?:kb-[a-z-]+|gateway\/[a-z-]+|remote-access\/[a-z-]+|session-unavailable|openSession)$/.test(value)) return value
      }
      return 'failed'
    }
    const sid = codec('string', x => { check(text(x)); return x })
    const parameter = (wire, codec) => ({name:wire, wire, source:'json', codec})
    const inputs = {save:parameter('selection', codec('Selection', selection)), configure:parameter('config', codec('Config', config))}
    const results = {get:snapshot, list:catalog, save:snapshot, settings, configure:settings}
    const descriptors = Object.keys(results).map(method => ({
      id: `${pkg}#${ns}/${method}`, namespace:ns, service:ns, method, invocation:{kind:'direct'},
      parameters:[parameter('sessionId', sid), ...(inputs[method] ? [inputs[method]] : [])],
      result:codec(method === 'list' ? 'Catalog' : method === 'get' || method === 'save' ? 'Snapshot' : 'Settings', results[method]),
    }))

    const css = `
      .ykb-dock,.ykb-panel{--line:var(--dsw-alias-border-l1);--border2:var(--dsw-alias-border-l2);--base:var(--dsw-alias-bg-base);--soft:var(--dsw-alias-bg-layer-1);--layer2:var(--dsw-alias-bg-layer-2);--overlay:var(--dsw-alias-bg-overlay);--ink:var(--dsw-alias-label-primary);--muted:var(--dsw-alias-label-secondary);--accent:var(--dsw-alias-brand-primary);--danger:var(--dsw-alias-state-error-primary);--tint:color-mix(in srgb,var(--accent) 10%,transparent);color:var(--ink);font:inherit;font-size:13px;line-height:1.4}
      .ykb-dock{display:flex;align-items:center;gap:1px;border:1px solid transparent;border-radius:8px;color:var(--muted);font-size:12px;max-width:min(220px,36vw)}
      .ykb-dock[data-active=true]{color:var(--accent);background:color-mix(in srgb,var(--accent) 8%,transparent);border:1px solid color-mix(in srgb,var(--accent) 22%,transparent)}
      .ykb-chip,.ykb-remove{appearance:none;border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:5px;border-radius:7px;min-height:24px}
      .ykb-chip{padding:3px 6px;min-width:0}
      .ykb-remove{padding:3px;margin-right:1px}
      .ykb-chip:hover:not(:disabled),.ykb-remove:hover:not(:disabled){background:var(--layer2);color:var(--ink)}
      .ykb-chip:disabled,.ykb-remove:disabled{opacity:.45;cursor:default}
      .ykb-chip:focus-visible,.ykb-panel :focus-visible,.ykb-remove:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
      .ykb-clip{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
      .ykb-more{flex:none;font-size:11px;opacity:.8}
      .ykb-strict{flex:none;font-size:10px;padding:1px 5px;border-radius:4px;background:var(--tint);color:var(--accent)}
      .ykb-panel{box-sizing:border-box;position:fixed;inset:auto;margin:0;padding:0;width:min(360px,calc(100vw - 24px));max-height:calc(100dvh - 24px);overflow:hidden;border:1px solid var(--border2);border-radius:14px;background:var(--overlay);color:var(--ink);box-shadow:0 12px 32px color-mix(in srgb,var(--ink) 14%,transparent)}
      .ykb-panel::backdrop{background:transparent}
      .ykb-content{display:flex;flex-direction:column;max-height:calc(100dvh - 24px);overflow:hidden}
      .ykb-head{display:flex;align-items:center;gap:6px;padding:10px 10px 9px 14px;border-bottom:1px solid var(--line);flex:none}
      .ykb-head strong{flex:1;font-size:14px;font-weight:600;line-height:1.35}
      .ykb-icon{appearance:none;border:0;background:transparent;color:var(--muted);width:28px;height:28px;display:grid;place-items:center;border-radius:7px;cursor:pointer;padding:0;flex:none}
      .ykb-icon:hover:not(:disabled){background:var(--layer2);color:var(--ink)}
      .ykb-icon:disabled{opacity:.4;cursor:default}
      .ykb-body{padding:12px 14px;overflow:auto;display:flex;flex-direction:column;gap:12px;min-height:0}
      .ykb-field{display:flex;flex-direction:column;gap:5px;min-width:0}
      .ykb-label{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--muted);font-size:12px;font-weight:500}
      .ykb-label b{font-weight:400;font-variant-numeric:tabular-nums}
      .ykb-panel select,.ykb-panel input[type=search]{box-sizing:border-box;width:100%;min-height:32px;border:1px solid var(--border2);border-radius:8px;background:var(--base);color:var(--ink);padding:6px 9px;font:inherit;font-size:13px;line-height:1.4;margin:0}
      .ykb-panel select:focus,.ykb-panel input[type=search]:focus{border-color:var(--accent);outline:none;box-shadow:0 0 0 2px var(--tint)}
      .ykb-panel select:disabled,.ykb-panel input[type=search]:disabled{opacity:.55}
      .ykb-list{display:flex;flex-direction:column;gap:1px;max-height:250px;overflow:auto;overscroll-behavior:contain;margin:0 -4px;padding:0 4px}
      .ykb-option{display:flex;align-items:center;gap:9px;padding:7px 8px;border-radius:8px;cursor:pointer;min-width:0}
      .ykb-option:hover{background:var(--layer2)}
      .ykb-option[data-checked=true]{background:var(--tint)}
      .ykb-option input{flex:none;width:15px;height:15px;margin:0;accent-color:var(--accent)}
      .ykb-option span{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;flex:1}
      .ykb-option small{font-size:11px;color:var(--muted);flex:none}
      .ykb-empty{padding:20px 10px;text-align:center;border:1px dashed var(--border2);border-radius:10px;color:var(--muted)}
      .ykb-switch{display:flex;flex-direction:column;gap:9px;padding:10px;border:1px solid color-mix(in srgb,var(--accent) 25%,var(--line));border-radius:10px;background:var(--tint);font-size:12px}
      .ykb-switch strong{display:block;margin-bottom:2px;font-weight:600}
      .ykb-switch-actions{display:flex;justify-content:flex-end;gap:6px}
      .ykb-modes{display:grid;grid-template-columns:1fr 1fr;gap:2px;padding:3px;border-radius:9px;background:var(--layer2)}
      .ykb-mode{appearance:none;border:0;background:transparent;color:var(--muted);border-radius:7px;padding:5px 8px;font:inherit;font-size:12px;cursor:pointer;min-height:28px}
      .ykb-mode[aria-pressed=true]{background:var(--overlay);color:var(--accent);font-weight:600;box-shadow:0 1px 2px color-mix(in srgb,var(--ink) 10%,transparent)}
      .ykb-mode:disabled{opacity:.5;cursor:default}
      .ykb-note{margin:0;color:var(--muted);font-size:11px}
      .ykb-progress{height:2px;overflow:hidden;border-radius:1px;background:var(--line);flex:none}
      .ykb-progress:after{content:'';display:block;width:35%;height:100%;background:var(--accent);animation:ykb-progress 1.1s ease-in-out infinite}
      @keyframes ykb-progress{from{transform:translateX(-100%)}to{transform:translateX(320%)}}
      .ykb-error{display:flex;flex-wrap:wrap;align-items:center;gap:6px;color:var(--danger);font-size:12px}
      .ykb-error code{font-size:11px;color:var(--muted)}
      .ykb-foot{display:flex;align-items:center;gap:8px;padding:10px 14px;border-top:1px solid var(--line);flex:none}
      .ykb-foot-actions{display:flex;align-items:center;gap:8px;margin-left:auto}
      .ykb-btn{appearance:none;border:1px solid var(--border2);background:var(--base);color:var(--ink);border-radius:8px;min-height:32px;padding:6px 12px;font:inherit;font-size:13px;font-weight:500;cursor:pointer;white-space:nowrap}
      .ykb-btn:hover:not(:disabled){background:var(--layer2)}
      .ykb-btn:disabled{opacity:.45;cursor:default}
      .ykb-btn-primary{color:var(--accent);background:var(--tint);border-color:color-mix(in srgb,var(--accent) 28%,transparent);font-weight:600}
      .ykb-btn-primary:hover:not(:disabled){background:color-mix(in srgb,var(--accent) 16%,transparent)}
      .ykb-link{appearance:none;border:0;background:transparent;color:var(--accent);padding:4px 2px;font:inherit;font-size:12px;cursor:pointer;border-radius:5px}
      .ykb-link:hover:not(:disabled){background:var(--tint)}
      .ykb-link:disabled{opacity:.45;cursor:default}
      @media (prefers-reduced-motion:reduce){.ykb-progress:after{animation:none;width:100%;opacity:.5}}
    `
    const glyph = path => h('svg',{width:15,height:15,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:path}))
    const book = 'M2 4c4-1 7 0 10 2 3-2 6-3 10-2v15c-4-1-7 0-10 2-3-2-6-3-10-2ZM12 6v15M17 4v7'
    const close = 'M6 6l12 12M6 18 18 6'
    const refresh = 'M20 10a8 8 0 1 0-1 6M20 4v6h-6'
    const button = (label, onClick, child, props) => h('button',{type:'button',title:label,'aria-label':label,onClick,...props},child)

    function Panel({anchor, dismiss, title, children}) {
      const ref = useRef(null)
      useLayoutEffect(() => {
        const node = ref.current, win = node.ownerDocument.defaultView
        node.showModal()
        function place() {
          const {left, top} = anchor.current.getBoundingClientRect()
          node.style.left = `${Math.max(12, Math.min(left, win.innerWidth - node.offsetWidth - 12))}px`
          node.style.top = `${Math.max(12, Math.min(top - node.offsetHeight - 8, win.innerHeight - node.offsetHeight - 12))}px`
        }
        place()
        const observer = new win.ResizeObserver(place)
        observer.observe(node)
        win.addEventListener('resize', place)
        return () => { observer.disconnect(); win.removeEventListener('resize', place); node.close() }
      }, [anchor])
      return h('dialog',{ref,className:'ykb-panel','aria-label':title,
        onCancel:e => { e.preventDefault(); dismiss() }, onKeyDown:e => e.stopPropagation(),
        onClick:e => {
          if (e.target !== ref.current) return
          const box = ref.current.getBoundingClientRect()
          if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) dismiss()
        }},children)
    }

    function createEntry(ctx, t) {
      const pending = new Map()
      async function call(method, sessionId, ...args) {
        let result
        try { result = await ctx.remote.kbSelector[method](sessionId, ...args) }
        catch (e) {
          const code = errorCode(e)
          throw Error(code === 'session-unavailable' ? 'openSession' : code)
        }
        if (!result?.ok) {
          const code = errorCode(result?.error)
          throw Error(code === 'session-unavailable' ? 'openSession' : code)
        }
        return results[method](result.value)
      }
      function Picker({sessionId, Portal}) {
        const anchor = useRef(null), epoch = useRef(0)
        const [current, setCurrent] = useState(null)
        const [draft, setDraft] = useState(null)
        const [rows, setRows] = useState([])
        const [prefs, setPrefs] = useState(null)
        const [search, setSearch] = useState('')
        const [opened, setOpened] = useState(false)
        const [busy, setBusy] = useState('loading')
        const [error, setError] = useState('')
        const [detail, setDetail] = useState('')
        const [pendingServer, setPendingServer] = useState('')

        async function load(edit, keepDraft = false) {
          if (busy === 'saving' || busy === 'switching') return
          const token = ++epoch.current
          setBusy('loading'); setError(''); setDetail(''); setPendingServer('')
          if (edit) setRows([])
          try {
            if (pending.has(sessionId)) await pending.get(sessionId)
            if (token !== epoch.current) return
            const saved = await call('get', sessionId)
            if (token !== epoch.current) return
            setCurrent(saved)
            if (!edit) return
            const nextPrefs = await call('settings', sessionId)
            if (token !== epoch.current) return
            setPrefs(nextPrefs)
            const list = await call('list', sessionId)
            if (token !== epoch.current) return
            setRows(list)
            if (!keepDraft || saved.revision !== draft?.revision || saved.configRevision !== draft?.configRevision) setDraft(saved)
          } catch (e) {
            if (token !== epoch.current) return
            const open = e?.message === 'openSession'
            setError(open ? 'openSession' : 'loadError')
            setDetail(open ? '' : errorCode(e))
          } finally { if (token === epoch.current) setBusy('') }
        }
        useLayoutEffect(() => {
          void load(false)
          return () => { ++epoch.current }
        }, [sessionId])

        function resetPanel() {
          ++epoch.current
          setOpened(false); setSearch(''); setPendingServer(''); setRows([]); setDraft(null)
          setError(''); setDetail(''); setBusy('')
        }
        function dismiss() {
          if (busy === 'saving' || busy === 'switching') return
          resetPanel()
        }
        function openPicker() {
          if (busy === 'saving' || busy === 'switching') return
          setOpened(true); setSearch(''); setPendingServer('')
          void load(true)
        }
        async function save(ids, mode) {
          if (!current || busy || pending.has(sessionId) || error) return
          const token = ++epoch.current
          setBusy('saving'); setError(''); setDetail('')
          const write = call('save', sessionId, {ids, mode:ids.length ? mode : 'prefer', revision:current.revision, configRevision:current.configRevision})
          pending.set(sessionId, write.then(() => {}, () => {}))
          try {
            const saved = await write
            if (token !== epoch.current) return
            setCurrent(saved); setDraft(saved); resetPanel()
          } catch (e) {
            if (token !== epoch.current) return
            const open = e?.message === 'openSession'
            setError(open ? 'openSession' : 'saveError')
            setDetail(open ? '' : errorCode(e)); setOpened(true)
          } finally {
            pending.delete(sessionId)
            if (token === epoch.current) setBusy('')
          }
        }
        async function switchConnection() {
          if (!prefs || !pendingServer || busy || pending.has(sessionId) || pendingServer === prefs.server) return
          const token = ++epoch.current
          setBusy('switching'); setError(''); setDetail('')
          const write = call('configure', sessionId, {server:pendingServer, defaultMode:prefs.defaultMode, revision:prefs.revision})
          pending.set(sessionId, write.then(() => {}, () => {}))
          try {
            const saved = await write
            if (token !== epoch.current) return
            pending.delete(sessionId)
            setPrefs(saved); setPendingServer('')
            await load(true)
          } catch (e) {
            if (token !== epoch.current) return
            const open = e?.message === 'openSession'
            setError(open ? 'openSession' : 'configError')
            setDetail(open ? '' : errorCode(e)); setPendingServer('')
          } finally {
            pending.delete(sessionId)
            if (token === epoch.current) setBusy('')
          }
        }

        const ids = draft?.ids || []
        const mode = draft?.mode || 'prefer'
        const count = current?.ids.length || 0
        const active = count > 0
        const currentServer = prefs?.server || current?.server || ''
        const servers = prefs?.servers || []
        const choices = currentServer && !servers.includes(currentServer) ? [currentServer, ...servers] : servers
        const selectedServer = pendingServer || currentServer
        const switching = !!pendingServer && pendingServer !== currentServer
        const locked = !!busy || switching
        const query = search.trim().toLowerCase()
        const visible = rows.filter(row => row.name.toLowerCase().includes(query))
        const valid = new Set(rows.map(row => row.id))
        const missing = ids.filter(id => !valid.has(id))
        const changed = !!draft && !!current && (
          ids.length !== current.ids.length || ids.some((id, i) => id !== current.ids[i]) ||
          (ids.length > 0 && mode !== current.mode)
        )
        const chipLabel = active ? `${current.names.join('、')}，${t('kb')}` : t('kb')
        function option({id, name}, stale = false) {
          const checked = ids.includes(id)
          return h('label',{key:id,className:'ykb-option','data-checked':checked},
            h('input',{type:'checkbox',checked,disabled:locked || !draft,
              onChange:() => setDraft({...draft, ids:checked ? ids.filter(v => v !== id) : [...ids, id]})}),
            h('span',{title:name},name), stale && h('small',{className:'ykb-note'},t('stale')))
        }
        const showSearch = rows.length > 3 || search !== ''
        return h('div',{className:'ykb-dock',ref:anchor,'data-active':active},
          h('style',null,css),
          h('button',{type:'button',className:'ykb-chip',title:active ? `${current.names.join('、')} · ${t(current.mode)}` : t('kb'),
            'aria-label':chipLabel,'aria-haspopup':'dialog','aria-expanded':opened,
            onClick:openPicker,disabled:locked},
            glyph(book),h('span',{className:'ykb-clip'},active ? current.names[0] : t('kb')),
            count > 1 && h('span',{className:'ykb-more'},`+${count - 1}`),
            active && current.mode === 'strict' && h('span',{className:'ykb-strict'},t('strict'))),
          active && button(t('remove'),() => save([], 'prefer'), glyph(close), {className:'ykb-remove',disabled:locked}),
          opened && h(Portal,null,h(Panel,{anchor,dismiss,title:t('title')},
            h('div',{className:'ykb-content'},
              h('div',{className:'ykb-head'},h('strong',null,t('title')),
                button(t('refresh'),() => load(true, true), glyph(refresh), {className:'ykb-icon',disabled:locked}),
                button(t('close'),dismiss,glyph(close),{className:'ykb-icon',disabled:busy === 'saving' || busy === 'switching'})),
              busy && h('div',{className:'ykb-progress','aria-label':t(busy)}),
              h('div',{className:'ykb-body'},
                h('label',{className:'ykb-field'},
                  h('span',{className:'ykb-label'},t('connection')),
                  h('select',{'aria-label':t('connection'),value:selectedServer,disabled:!!busy || !prefs,
                    onChange:e => setPendingServer(e.target.value === currentServer ? '' : e.target.value)},
                    choices.map(name => h('option',{key:name,value:name}, servers.includes(name) ? name : `${name} · ${t('notDetected')}`)))),
                switching && h('div',{className:'ykb-switch'},h('span',null,h('strong',null,selectedServer),t('switchConfirm')),
                  h('div',{className:'ykb-switch-actions'},
                    button(t('switchCancel'),() => setPendingServer(''), t('switchCancel'), {className:'ykb-btn',disabled:!!busy}),
                    button(t('switchAction'),switchConnection,t('switchAction'),{className:'ykb-btn ykb-btn-primary',disabled:!!busy || !prefs}))),
                h('div',{className:'ykb-field'},
                  h('div',{className:'ykb-label'},h('span',null,t('libraries')),h('b',null,rows.length)),
                  showSearch && h('input',{type:'search',placeholder:t('search'),'aria-label':t('search'),autoComplete:'off',spellCheck:false,
                    value:search,disabled:locked,onChange:e => setSearch(e.target.value)})),
                error
                  ? h('div',{className:'ykb-error',role:'alert'},t(error),
                      detail && detail !== 'failed' && h('code',null,`[${detail}]`))
                  : busy === 'loading' && !rows.length ? null
                    : h('div',{className:'ykb-list'},
                        missing.map(id => option({id,name:current?.names[current.ids.indexOf(id)] || t('stale')}, true)),
                        visible.map(row => option(row)),
                        !visible.length && !missing.length && h('div',{className:'ykb-empty'},t(rows.length ? 'noMatch' : 'empty'))),
                ids.length > 0 && !switching && h('div',{className:'ykb-field'},
                  h('div',{className:'ykb-modes'},['prefer','strict'].map(key =>
                    h('button',{key,type:'button',className:'ykb-mode','aria-label':t(key),'aria-pressed':mode === key,disabled:locked || !draft,
                      onClick:() => setDraft({...draft,mode:key})},t(key)))),
                  h('p',{className:'ykb-note'},t(`${mode}Hint`)))),
              h('div',{className:'ykb-foot'},
                ids.length > 0 && h('button',{type:'button',className:'ykb-link','aria-label':t('clear'),disabled:locked,
                  onClick:() => setDraft({...draft,ids:[]})},t('clear')),
                h('div',{className:'ykb-foot-actions'},
                  button(t('cancel'),dismiss,t('cancel'),{className:'ykb-btn',disabled:busy === 'saving' || busy === 'switching'}),
                  button(t('apply'),() => save(ids, mode),t(busy === 'saving' ? 'saving' : 'apply'),{
                    className:'ykb-btn ykb-btn-primary',
                    disabled:locked || !draft || !changed || !current || !!error || !!missing.length || !currentServer,
                  })))))))
      }
      return function Entry({sessionId, useAccess, useDocumentPortal}) {
        const canRead = useAccess('kbSelector/get')
        const canList = useAccess('kbSelector/list')
        const canSave = useAccess('kbSelector/save')
        const canSettings = useAccess('kbSelector/settings')
        const canConfigure = useAccess('kbSelector/configure')
        const Portal = useDocumentPortal()
        return text(sessionId) && canRead && canList && canSave && canSettings && canConfigure
          ? h(Picker,{key:sessionId,sessionId,Portal}) : null
      }
    }
    return {
      inject:['slots','locale','remote'],
      async apply(ctx) {
        await ctx.remote.$mount({package:pkg, descriptors})
        ctx.effect(() => ctx.locale.register(ns, messages), 'kbSelector: locale')
        const t = ctx.locale.bind(ns)
        ctx.inject(['remote:kbSelector', 'slots', 'locale'], scope => {
          const Entry = createEntry(scope, t)
          scope.slots.inject(slot, () => scope.slots.register({name:slot,id:'yann-kb-selector',order:2,label:() => t('kb')},Entry))
        })
      },
    }
  },
})
