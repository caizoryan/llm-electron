import type {
  UserMessage,
  AssistantMessage,
  ToolResultMessage,
  TextContent,
  ThinkingContent,
  ToolCall,
  Usage,
} from '../sessionTypes.js'
import type { AgentSessionEvent } from '@earendil-works/pi-coding-agent'

type IncomingBridgeEvent = AgentSessionEvent | { type: 'error'; message?: string; error?: unknown }

function emptyAssistantMessage(usage?: Usage): AssistantMessage {
  return {
    type: 'message',
    role: 'assistant',
    content: [],
    model: '',
    usage: usage ?? {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
    },
    stopReason: 'stop',
    timestamp: Date.now(),
  }
}

export type EventType =
  | 'response_start'
  | 'text_delta'
  | 'reasoning_delta'
  | 'tool_call'
  | 'tool_result'
  | 'response_end'
  | 'error'
  | 'user_message'

export const EventTypes: Record<string, EventType> = {
  RESPONSE_START: 'response_start',
  TEXT_DELTA: 'text_delta',
  REASONING_DELTA: 'reasoning_delta',
  TOOL_CALL: 'tool_call',
  TOOL_RESULT: 'tool_result',
  RESPONSE_END: 'response_end',
  ERROR: 'error',
  USER_MESSAGE: 'user_message',
} as const

export interface ResponseStartEvent {
  type: 'response_start'
  model: string
  timestamp: number
}

export interface TextDeltaEvent {
  type: 'text_delta'
  part: TextContent
  timestamp: number
}

export interface ReasoningDeltaEvent {
  type: 'reasoning_delta'
  part: ThinkingContent
  timestamp: number
}

export interface ToolCallEvent {
  type: 'tool_call'
  part: ToolCall
  timestamp: number
}

export interface ToolResultEvent {
  type: 'tool_result'
  message: ToolResultMessage
  timestamp: number
}

export interface ResponseEndEvent {
  type: 'response_end'
  message: AssistantMessage
  timestamp: number
}

export interface ErrorEvent {
  type: 'error'
  message: string
  timestamp: number
}

export interface UserMessageEvent {
  type: 'user_message'
  message: UserMessage
  timestamp: number
}

export type AgentEventLocal =
  | ResponseStartEvent
  | TextDeltaEvent
  | ReasoningDeltaEvent
  | ToolCallEvent
  | ToolResultEvent
  | ResponseEndEvent
  | ErrorEvent
  | UserMessageEvent

export function createEvent<T extends AgentEventLocal['type']>(
  type: T,
  payload: Omit<Extract<AgentEventLocal, { type: T }>, 'type' | 'timestamp'> = {} as any
): Extract<AgentEventLocal, { type: T }> {
  return { type, ...payload, timestamp: Date.now() } as Extract<AgentEventLocal, { type: T }>
}

// ---------------------------------------------------------------------------
// Pi-sdk event mapping
// ---------------------------------------------------------------------------

export function mapPiSdkEvent(piEvent: IncomingBridgeEvent): AgentEventLocal | null {
  switch (piEvent.type) {
    case 'message_update': {
      const assistantEvent = (piEvent as any).assistantMessageEvent
      if (!assistantEvent) return null

      if (assistantEvent.type === 'text_delta') {
        return createEvent(EventTypes.TEXT_DELTA, {
          part: { type: 'text', text: assistantEvent.delta ?? '' },
        })
      }

      if (assistantEvent.type === 'thinking_delta') {
        return createEvent(EventTypes.REASONING_DELTA, {
          part: { type: 'thinking', thinking: assistantEvent.delta ?? '' },
        })
      }

      return null
    }

    case 'message_start':
    case 'agent_start':
      return createEvent(EventTypes.RESPONSE_START, {
        model: (piEvent as any).model ?? '',
      })

    case 'message_end': {
      const message = (piEvent as any).message as AssistantMessage | undefined
      return createEvent(EventTypes.RESPONSE_END, {
        message: message ?? ({} as AssistantMessage),
      })
    }

    case 'agent_end': {
      return createEvent(EventTypes.RESPONSE_END, {
        message: emptyAssistantMessage((piEvent as any).usage as Usage | undefined),
      })
    }

    case 'tool_execution_start': {
      return createEvent(EventTypes.TOOL_CALL, {
        part: {
          type: 'toolCall',
          id: (piEvent as any).toolCallId ?? '',
          name: (piEvent as any).toolName ?? '',
          arguments: JSON.stringify((piEvent as any).args ?? ''),
        },
      })
    }

    case 'tool_execution_end': {
      const result = (piEvent as any).result
      const text = typeof result === 'string' ? result : JSON.stringify(result ?? '')
      return createEvent(EventTypes.TOOL_RESULT, {
        message: {
          type: 'message',
          role: 'tool',
          toolCallId: (piEvent as any).toolCallId ?? '',
          toolName: (piEvent as any).toolName ?? '',
          content: [{ type: 'text', text }],
          isError: (piEvent as any).isError ?? false,
        } as ToolResultMessage,
      })
    }

    case 'error': {
      return createEvent(EventTypes.ERROR, {
        message: ((piEvent as any).message ?? (piEvent as any).error ?? 'Unknown error').toString(),
      })
    }

    default:
      return null
  }
}
