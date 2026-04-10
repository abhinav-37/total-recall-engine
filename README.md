# 🧠 Agent Memory

Persistent vector memory for AI coding agents. Stores memories as semantic embeddings in ChromaDB for natural-language recall across sessions.

## Architecture

```mermaid
graph LR
    A[Agent - Roo/Cursor] -->|stdio JSON-RPC| B[MCPServer.ts]
    B --> C[AgentMemory - memory.ts]
    C -->|HTTP :8000| D[(ChromaDB)]
    E[Browser UI - ui/] -->|fetch| F[server.py :3456]
    F -->|proxy| D
    F -->|proxy| G[RestServer.ts :3457]
```

## Quick Start

**Prerequisites:** Node.js 18+, Python 3 (for UI), ChromaDB running on `:8000`

```bash
git clone git@github.com:vutto-org/agent-memory.git
cd agent-memory
npm install
npm run build
```

## ChromaDB Setup

```bash
# Docker (recommended)
docker run -d --name chromadb -p 8000:8000 -v chroma-data:/chroma/chroma chromadb/chroma

# OR pip
pip install chromadb
chroma run --path ./chroma-data
```

## Running

| What | Command | Port |
|---|---|---|
| MCP Server (stdio) | `npm start` | — |
| REST API | `npm run rest` | 3457 |
| UI | `npm run ui:open` | 3456 |
| Full dev stack | `npm run dev` | 3456 + 3457 |

## MCP Tools

| Tool | Args | Description |
|---|---|---|
| `memory_remember` | `key`, `value`, `tags[]?`, `confidence?` | Store/upsert a memory |
| `memory_recall` | `query`, `tags[]?` | Semantic search (top-K cosine) |
| `memory_get` | `key` | Exact key lookup |
| `memory_forget` | `key` | Delete a memory |
| `memory_list` | `tag?` | List all memories, optionally by tag |

## REST API (port 3457)

| Method | Path | Description |
|---|---|---|
| GET | `/memory?repo=&tag=` | List memories |
| POST | `/memory` | Create/upsert `{repo, key, value, tags[], confidence}` |
| PUT | `/memory/:key?repo=` | Update memory |
| DELETE | `/memory/:key?repo=` | Delete memory |

## IDE Setup

### Cursor

Settings → MCP Servers → Add:

```json
{
  "mcpServers": {
    "agent-memory": {
      "command": "node",
      "args": ["/absolute/path/to/dist/MCPServer.js"],
      "env": {
        "MEMORY_REPO": "your-project-name"
      }
    }
  }
}
```

### Roo Code (VS Code)

Add to `.roo/mcp.json` or via Roo Code UI:

```json
{
  "mcpServers": {
    "agent-memory": {
      "command": "node",
      "args": ["/absolute/path/to/dist/MCPServer.js"],
      "env": {
        "MEMORY_REPO": "your-project-name"
      }
    }
  }
}
```

> **Tip:** Paste the contents of `ROO custom instructions.md` into Roo Code → Settings → Custom Instructions to teach the agent when to use memory tools.

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `MEMORY_REPO` | CWD folder name | Memory namespace |
| `REST_PORT` | `3457` | REST server port |

ChromaDB URL is hardcoded to `http://localhost:8000`.

## Tech Stack

- **TypeScript / Node.js** — core runtime
- **ChromaDB** — vector store
- **`@xenova/transformers`** — local embeddings with `Xenova/all-MiniLM-L6-v2` (no API key needed)
- **`@modelcontextprotocol/sdk`** — MCP server protocol
- **Python** — UI proxy server

## .gitignore

The included `.gitignore` covers:

```
node_modules/  dist/  .cache/  *.js.map  .DS_Store
```
