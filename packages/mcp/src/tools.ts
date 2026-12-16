export const MARKJ_MCP_TOOLS = [
  {
    name: 'scene_tx',
    description:
      'Create, switch, or patch a MarkJ scene JSON (upsert/remove entities), auto-deriving AABB halfExtents from Sculta-Pipe scripts or .glb meshes. Pass scene="my_game" (with resetScene=true to start fresh) to build new games without editing MCP config. Set compileGlb=true to invoke sculta-3d CLI into assets/<id>.glb.',
    inputSchema: {
      type: 'object',
      properties: {
        scene: {
          type: 'string',
          description: 'Optional scene name or filename inside scenes/ (e.g. "maze_puzzle" or "maze_puzzle.markj.json"). Creates a new scene file if it does not exist.'
        },
        resetScene: {
          type: 'boolean',
          description: 'When true, initializes a clean empty scene before applying ops.'
        },
        name: {
          type: 'string',
          description: 'Optional internal scene name when creating or resetting a scene.'
        },
        gravity: {
          type: 'number',
          description: 'Optional gravity in m/s^2 (default -24).'
        },
        compileGlb: {
          type: 'boolean',
          description: 'When true, compiles scultaPipe scripts via external sculta-3d CLI into assets/<id>.glb.'
        },
        ops: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              op: { type: 'string', enum: ['upsert', 'remove'] },
              id: { type: 'string' },
              entity: { type: 'object' }
            },
            required: ['op']
          }
        }
      },
      required: ['ops']
    }
  },
  {
    name: 'sim_step',
    description:
      'Run N headless 60Hz deterministic frames with scripted inputs and gameplay invariants (e.g. y > -2.0, overlap:goal_beacon).',
    inputSchema: {
      type: 'object',
      properties: {
        scene: {
          type: 'string',
          description: 'Optional scene name inside scenes/ to switch to before simulating.'
        },
        frames: { type: 'integer', default: 180 },
        trackEntity: { type: 'string', default: 'player' },
        inputs: { type: 'array', items: { type: 'object' } },
        invariants: { type: 'array', items: { type: 'object' } }
      }
    }
  },
  {
    name: 'sim_inspect',
    description:
      'Query exact spatial facts (entity transforms, velocities, contacts, raycasts, surface-to-surface gaps, and available scenes) as JSON.',
    inputSchema: {
      type: 'object',
      properties: {
        scene: {
          type: 'string',
          description: 'Optional scene name inside scenes/ to inspect.'
        },
        entityId: { type: 'string' },
        measureGap: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 2 },
        raycast: {
          type: 'object',
          properties: {
            origin: { type: 'array', items: { type: 'number' } },
            dir: { type: 'array', items: { type: 'number' } },
            maxDist: { type: 'number' },
            ignoreId: { type: 'string' }
          }
        }
      }
    }
  },
  {
    name: 'sim_render',
    description:
      'Return a structured camera framing summary for the active or requested scene.',
    inputSchema: {
      type: 'object',
      properties: {
        scene: {
          type: 'string',
          description: 'Optional scene name inside scenes/.'
        },
        cameraPos: { type: 'array', items: { type: 'number' } },
        lookAt: { type: 'array', items: { type: 'number' } }
      }
    }
  }
];
