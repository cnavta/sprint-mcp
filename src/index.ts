#!/usr/bin/env node

/**
 * Sprint MCP Server
 *
 * MCP server providing Sprint Protocol tooling for LLM-driven development workflows.
 * Implements tools for managing sprints according to the protocol defined in AGENTS.md.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { logger } from './common/logger.js';
import { startSprintTool } from './tools/start-sprint.js';
import { checkSprintStatusTool } from './tools/check-sprint-status.js';
import { regenerateSprintIndexTool } from './tools/regenerate-sprint-index.js';
import { updateSprintStatusTool } from './tools/update-sprint-status.js';
import { completeSprintTool } from './tools/complete-sprint.js';
import { cleanupSprintTool } from './tools/cleanup-sprint.js';
import { archiveSprintTool } from './tools/archive-sprint.js';
import { autoArchiveSprintsTool } from './tools/auto-archive-sprints.js';
import { backlogReadTool, backlogWriteTool, BACKLOG_READ_TOOL, BACKLOG_WRITE_TOOL } from './tools/backlog-tools.js';

/**
 * Initialize and start the MCP server
 */
async function main() {
  logger.info('Starting Sprint MCP Server...');

  const server = new Server(
    {
      name: 'sprint-mcp',
      version: '0.1.0',
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  // Register tool handlers
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    logger.debug('Handling list_tools request');
    return {
      tools: [
        {
          name: 'start-sprint',
          description: 'Initialize a new sprint with manifest and directory structure. Checks for active sprints first. Optionally records dependencies on other sprints, or (with human approval) stacks on another sprint\'s branch.',
          inputSchema: {
            type: 'object',
            properties: {
              title: {
                type: 'string',
                description: 'Concise sprint title',
              },
              goal: {
                type: 'string',
                description: 'Clear sprint objective',
              },
              owner: {
                type: 'string',
                description: 'GitHub handle or name of sprint owner',
              },
              dependsOn: {
                type: 'array',
                items: { type: 'string' },
                description: 'Optional sprint IDs this sprint depends on (R7). Its handoff waits until each has merged into main.',
              },
              stackOn: {
                type: 'string',
                description: "Optional sprint ID to stack on: start from that active sprint's branch instead of main. Requires stackApproved.",
              },
              stackApproved: {
                type: 'boolean',
                description: 'Set to true only when the human has explicitly approved stacking on stackOn in this conversation (D6).',
              },
            },
            required: ['title', 'goal', 'owner'],
          },
        },
        {
          name: 'check-sprint-status',
          description: 'Verify current sprint state and check for active sprints. Returns active sprint info or confirms no active sprints.',
          inputSchema: {
            type: 'object',
            properties: {},
          },
        },
        {
          name: 'regenerate-sprint-index',
          description: 'Rebuild the sprint index (planning/sprint-index.yaml) from scratch by scanning all sprint manifests. Use this to recover from index corruption or sync issues. Optionally create minimal manifests for directories that are missing them.',
          inputSchema: {
            type: 'object',
            properties: {
              repair: {
                type: 'boolean',
                description: 'If true, create minimal manifests for sprint directories that are missing them. These auto-generated manifests will have default values and should be reviewed.',
              },
            },
          },
        },
        {
          name: 'update-sprint-status',
          description: 'Atomically update sprint status in both the manifest and index. Updates status, completion metadata, and PR URL.',
          inputSchema: {
            type: 'object',
            properties: {
              sprintId: {
                type: 'string',
                description: 'Sprint ID (e.g., sprint-1-abc123). Optional: inferred from cwd when inside a sprint worktree, or when exactly one sprint is active. Required when several sprints are active and cwd is not a sprint worktree.',
              },
              cwd: {
                type: 'string',
                description: 'Your current working directory (absolute). When sprintId is omitted and you are inside a sprint worktree (.worktrees/sprint-<id>/), the sprint is inferred from it (Rule S3a).',
              },
              status: {
                type: 'string',
                description: 'New sprint status (planning, in-progress, validating, verifying, published, complete, cancelled). Cancelling is a human decision and requires reason.',
              },
              reason: {
                type: 'string',
                description: "Required when status is 'cancelled': the human's stated reason. Recorded as cancellationReason in the manifest.",
              },
              completedAt: {
                type: 'string',
                description: 'ISO 8601 timestamp when sprint was completed (optional)',
              },
              completionMode: {
                type: 'string',
                description: 'Completion mode: normal or forced (optional)',
              },
              pr: {
                type: 'string',
                description: 'GitHub Pull Request URL (optional)',
              },
            },
            required: [],
          },
        },
        {
          name: 'complete-sprint',
          description: 'Complete a sprint by validating artifacts, updating status, and providing completion summary. Automates Sprint Protocol §2.9 completion workflow.',
          inputSchema: {
            type: 'object',
            properties: {
              sprintId: {
                type: 'string',
                description: 'Sprint ID (e.g., sprint-7-f7cz9y). Optional: inferred from cwd when inside a sprint worktree, or when exactly one sprint is active. When several sprints are active, the human\'s completion declaration must name the sprint (Rule S6).',
              },
              cwd: {
                type: 'string',
                description: 'Your current working directory (absolute). When sprintId is omitted and you are inside a sprint worktree (.worktrees/sprint-<id>/), the sprint is inferred from it (Rule S3a).',
              },
              completionMode: {
                type: 'string',
                description: 'Completion mode: "normal" (requires all artifacts) or "forced" (allows completion despite missing artifacts)',
              },
              pr: {
                type: 'string',
                description: 'GitHub Pull Request URL if already created (optional)',
              },
            },
            required: ['completionMode'],
          },
        },
        {
          name: 'cleanup-sprint',
          description: 'Preview which sprint worktrees can be removed safely (sprint complete and merged into main, or cancelled; no uncommitted changes; no work missing from the merge) and which must be kept, with reasons. Planning artifacts are preserved. The removal itself runs with npm run sprint:cleanup after confirmation.',
          inputSchema: {
            type: 'object',
            properties: {
              sprintId: {
                type: 'string',
                description: 'Sprint ID to cleanup (e.g., sprint-6-24txmg). If omitted, shows all complete or cancelled sprints with worktrees.',
              },
              force: {
                type: 'boolean',
                description: 'Skip the safety checks (unmerged sprint, uncommitted changes, work missing from the merge). Only after the human confirms the work can be discarded; it will be lost.',
              },
            },
            required: [],
          },
        },
        {
          name: 'archive-sprint',
          description: 'Archive a complete or cancelled sprint that is merged into the main checkout: moves planning/<id>/ (or legacy planning/active/<id>/) to planning/archive/{year}/ and updates the index. Optional commit of the move; supports dry-run mode for preview.',
          inputSchema: {
            type: 'object',
            properties: {
              sprintId: {
                type: 'string',
                description: 'Sprint ID to archive (e.g., sprint-12-sdwpw0)',
              },
              dryRun: {
                type: 'boolean',
                description: 'Preview archival without making changes (default: false)',
              },
              commit: {
                type: 'boolean',
                description: 'Commit the move in the main checkout (default: false): only the archive paths, on the current branch, never pushed. Refused when other changes are already staged.',
              },
            },
            required: ['sprintId'],
          },
        },
        {
          name: 'auto-archive-sprints',
          description: 'Automatically archive completed sprints based on configurable criteria (age, count, or hybrid). Supports dry-run mode for preview.',
          inputSchema: {
            type: 'object',
            properties: {
              criteria: {
                type: 'string',
                description: 'Archive criteria: "age" (days old), "count" (keep N recent), or "hybrid" (both). Uses config default if omitted.',
                enum: ['age', 'count', 'hybrid'],
              },
              ageDays: {
                type: 'number',
                description: 'Age threshold in days. Sprints completed more than this many days ago are eligible. Uses config default if omitted.',
              },
              keepCount: {
                type: 'number',
                description: 'Number of sprints to keep in active/. Older sprints are eligible for archival. Uses config default if omitted.',
              },
              dryRun: {
                type: 'boolean',
                description: 'Preview archival without making changes (default: false)',
              },
              commit: {
                type: 'boolean',
                description: 'Commit all moves of the batch as one commit in the main checkout (default: false): only the archive paths, on the current branch, never pushed. Refused when other changes are already staged.',
              },
            },
            required: [],
          },
        },
        BACKLOG_READ_TOOL,
        BACKLOG_WRITE_TOOL,
      ],
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    logger.debug(`Handling call_tool request: ${request.params.name}`);

    try {
      let result;
      switch (request.params.name) {
        case 'start-sprint':
          result = await startSprintTool(request.params.arguments);
          break;
        case 'check-sprint-status':
          result = await checkSprintStatusTool(request.params.arguments);
          break;
        case 'regenerate-sprint-index':
          result = await regenerateSprintIndexTool(request.params.arguments);
          break;
        case 'update-sprint-status':
          result = await updateSprintStatusTool(request.params.arguments);
          break;
        case 'complete-sprint':
          result = await completeSprintTool(request.params.arguments);
          break;
        case 'cleanup-sprint':
          result = await cleanupSprintTool(request.params.arguments);
          break;
        case 'archive-sprint':
          result = await archiveSprintTool(request.params.arguments);
          break;
        case 'auto-archive-sprints':
          result = await autoArchiveSprintsTool(request.params.arguments);
          break;
        case 'backlog-read':
          result = await backlogReadTool(request.params.arguments);
          break;
        case 'backlog-write':
          result = await backlogWriteTool(request.params.arguments);
          break;
        default:
          throw new Error(`Unknown tool: ${request.params.name}`);
      }

      return {
        content: result.content,
        isError: result.isError,
      };
    } catch (error) {
      logger.error(`Error executing tool ${request.params.name}:`, error);
      return {
        content: [
          {
            type: 'text' as const,
            text: `Error: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  });

  // Connect to stdio transport
  const transport = new StdioServerTransport();
  await server.connect(transport);

  logger.info('Sprint MCP Server running on stdio');
}

// Start the server
main().catch((error) => {
  logger.error('Fatal error in main:', error);
  process.exit(1);
});
