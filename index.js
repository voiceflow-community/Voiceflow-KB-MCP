// MCP imports
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from '@modelcontextprotocol/sdk/types.js'

// Other imports
import axios from 'axios'
import dotenv from 'dotenv'

// Load environment variables
dotenv.config()

// Constants
const VOICEFLOW_API_URL =
  'https://general-runtime.voiceflow.com/knowledge-base/query'

// Default configuration from environment variables
const DEFAULT_SYNTHESIS = process.env.DEFAULT_SYNTHESIS !== 'false'
const DEFAULT_CHUNK_LIMIT = parseInt(process.env.DEFAULT_CHUNK_LIMIT || '3', 10)
const DEFAULT_MODEL = process.env.DEFAULT_MODEL || 'gpt-4o'
const DEFAULT_TEMPERATURE = parseFloat(process.env.DEFAULT_TEMPERATURE || '0.1')
const DEFAULT_SYSTEM_PROMPT =
  process.env.DEFAULT_SYSTEM_PROMPT ||
  'You are an AI assistant. Answer the question concisely using the provided knowledge base information.'

class VoiceflowKbServer {
  constructor() {
    this.server = new Server(
      {
        name: 'voiceflow-kb-server',
        version: '1.0.0',
      },
      {
        capabilities: {
          tools: {},
        },
      }
    )

    this.setupToolHandlers()

    // Log the configuration
    console.error('Voiceflow KB MCP Server Configuration:')
    console.error(`- Default Synthesis: ${DEFAULT_SYNTHESIS}`)
    console.error(`- Default Chunk Limit: ${DEFAULT_CHUNK_LIMIT}`)
    if (DEFAULT_SYNTHESIS) {
      console.error(`- Default Model: ${DEFAULT_MODEL}`)
      console.error(`- Default Temperature: ${DEFAULT_TEMPERATURE}`)
      console.error(
        `- Default System Prompt: ${DEFAULT_SYSTEM_PROMPT.substring(0, 30)}...`
      )
    }

    // Error handling
    this.server.onerror = (error) => {
      console.error('[MCP Error]', error)
    }

    process.on('SIGINT', async () => {
      await this.server.close()
      process.exit(0)
    })
  }

  setupToolHandlers() {
    // List available tools
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: 'query_knowledge_base',
          description: 'Query the Voiceflow Knowledge Base',
          inputSchema: {
            type: 'object',
            properties: {
              question: {
                type: 'string',
                description: 'The question to ask the knowledge base',
              },
              chunkLimit: {
                type: 'integer',
                description: `Number of chunks to use for response (default: ${DEFAULT_CHUNK_LIMIT})`,
              },
              synthesis: {
                type: 'boolean',
                description: `Whether to synthesize a response (default: ${DEFAULT_SYNTHESIS})`,
              },
              settings: {
                type: 'object',
                description:
                  'Optional settings for the query (only used when synthesis is true)',
                properties: {
                  model: {
                    type: 'string',
                    description: `The language model to use for summarization (default: ${DEFAULT_MODEL})`,
                  },
                  temperature: {
                    type: 'number',
                    description: `The temperature parameter for language model sampling (default: ${DEFAULT_TEMPERATURE})`,
                  },
                  system: {
                    type: 'string',
                    description: 'System message for the AI chat assistant',
                  },
                },
              },
              tags: {
                type: 'object',
                description: 'Optional filters to refine query based on tags',
              },
              filters: {
                type: 'object',
                description:
                  'Optional filters to query the KB with metadata criteria',
              },
            },
            required: ['question'],
          },
        },
      ],
    }))

    // Handle tool call requests
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      if (request.params.name === 'query_knowledge_base') {
        const args = request.params.arguments

        if (typeof args.question !== 'string' || args.question.trim() === '') {
          throw new McpError(
            ErrorCode.InvalidParams,
            'Question parameter must be a non-empty string'
          )
        }

        const apiKey = process.env.VOICEFLOW_API_KEY

        if (!apiKey) {
          throw new McpError(
            ErrorCode.InternalError,
            'VOICEFLOW_API_KEY not configured'
          )
        }

        // Prepare query parameters with defaults
        const queryParams = {
          question: args.question,
          chunkLimit:
            args.chunkLimit !== undefined
              ? args.chunkLimit
              : DEFAULT_CHUNK_LIMIT,
          synthesis:
            args.synthesis !== undefined ? args.synthesis : DEFAULT_SYNTHESIS,
        }

        // Only include settings if synthesis is enabled
        if (queryParams.synthesis) {
          queryParams.settings = {
            model:
              args.settings?.model !== undefined
                ? args.settings.model
                : DEFAULT_MODEL,
            temperature:
              args.settings?.temperature !== undefined
                ? args.settings.temperature
                : DEFAULT_TEMPERATURE,
            system:
              args.settings?.system !== undefined
                ? args.settings.system
                : DEFAULT_SYSTEM_PROMPT,
          }
        }

        // Add tags if provided
        if (args.tags) {
          queryParams.tags = args.tags
        }

        // Add filters if provided
        if (args.filters) {
          queryParams.filters = args.filters
        }

        console.error(`Processing query: "${args.question}"`)
        console.error(`- Synthesis: ${queryParams.synthesis}`)
        console.error(`- Chunk Limit: ${queryParams.chunkLimit}`)

        try {
          // Forward the request to Voiceflow KB Query API
          const response = await axios.post(VOICEFLOW_API_URL, queryParams, {
            headers: {
              Authorization: apiKey,
              'Content-Type': 'application/json',
            },
          })

          console.error('Query successful, returning response')

          // Return the response from Voiceflow API
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(response.data, null, 2),
              },
            ],
          }
        } catch (error) {
          console.error(
            'Error querying Voiceflow KB:',
            error.response?.data || error.message
          )

          throw new McpError(
            ErrorCode.InternalError,
            `Failed to query knowledge base: ${error.message}`
          )
        }
      }

      throw new McpError(
        ErrorCode.MethodNotFound,
        `Unknown tool: ${request.params.name}`
      )
    })
  }

  async run() {
    const transport = new StdioServerTransport()
    await this.server.connect(transport)
    console.error('Voiceflow KB MCP server running on stdio')
  }
}

// Start the MCP server
const server = new VoiceflowKbServer()
server.run().catch(console.error)
