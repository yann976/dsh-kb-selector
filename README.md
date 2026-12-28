# @yann/dsh-kb-selector 0.3.0

面向 DSH Web 0.4.0-alpha.1（Node CLI）与 WeKnora 0.9.3，复用已连接的 WeKnora MCP。用法见 bundle/docs/DETAIL.md。只为宿主所有者提供选择器；需要激活的会话和可直接调用 MCP 的工具环境。使用当前 CLI 入口解析宿主 SDK，不支持桌面打包或不兼容的其他版本。

插件只检查宿主中的本地工具声明，不探测或读取连接凭据：存在知识库列表工具，并具备完整的 Wiki 读取、文档读取或分块检索工具签名，才列为兼容连接。当前知识库连接全局保存，选择器在各会话独立保存所选知识库与使用方式。默认连接沿用 `KB` 以兼容旧记录，可在选择器顶部的「知识库连接」中改为其他检测到的 MCP 连接。切换连接会让所有会话的旧选库记录失效。

Host 通过 Cordis Typert、storageDomain、systemPrompt 和 tools 接口提供按会话保存的选择。网关校验 owner；客户端不能决定库名或跳过修订检查。统一工具 selected_kb 通过宿主工具管线调用只读白名单，不处理令牌。不能确认库 ID 或文档归属时拒绝；原文归属预查最多 50 页，每页 100 条。跨请求不是数据库事务，服务端白名单仍是授权边界。

## 开发与验证

在已设置 DSH_INSTALL_DIR 的 Node 26 环境运行 `node --test scripts/*.test.mjs`。测试包括模拟界面、工具管线、真实 SDK 两端网关与临时 JSON 存储。测试数据为合成数据；不连接模型。打包：`mkdir -p releases && npm pack ./bundle --ignore-scripts --pack-destination releases`。

安装后人工检查：刷新 Web，打开已有会话，在顶部「知识库连接」选择 MCP 连接，再勾选知识库和会话模式并应用；在另一会话检查默认关闭；返回并刷新，验证名称和模式；切换连接并确认旧选择失效；清除后确认不再搜索。插件控制已绑定及检测到的兼容知识库连接，不是网络、终端或文件系统沙箱。
