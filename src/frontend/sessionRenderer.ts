import { dom } from './lib/dom.js';
import { MD } from './lib/md.js';
import { memo, reactive } from './lib/chowk.js';
import { createEvent, EventTypes, mapPiSdkEvent } from '../agent/events.js'
import { createUserMessage } from '../agent/sessionFormat.js'
import { state, DEFAULT_CWD } from './state.js';

import { createPromptEditor, createCwdEditor, getPromptEditor, getCwdEditor, Vim } from './editor.js'
import { createToolCallItem, createToolCallResult } from './toolCallRenderer.js'
import { getText, MessageRole, createSessionItemElement, createNarrativizationBlock, createUsageBlock, renderSessionItem } from './messageRenderer.js'
import { createAgentRunningIndicator, createCwdModal, createCwdPicker, createModelDropdown, createThinkingToggle } from './sessionControls.js'

// ===============================
// STATE MANAGEMENT
// ===============================
let currentMessageContent = undefined
let currentMessageReasoning = undefined
let currentMessageElement = null;

// ===============================
// EVENT HANDLERS
// ===============================
const startAssistantMessage = () => {
  if (currentMessageElement) return

  currentMessageContent = reactive('');
  currentMessageReasoning = reactive('');
  currentMessageElement = createSessionItemElement(
    MessageRole.ASSISTANT,
    createNarrativizationBlock(currentMessageReasoning),
    memo(() => MD(currentMessageContent.value()), [currentMessageContent])
  );

  sessionMessagesContainer.appendChild(currentMessageElement);
};

const endAssistantMessage = () => {
  currentMessageContent = undefined;
  currentMessageReasoning = undefined;
  currentMessageElement = undefined;
};

const eventHandlers = {
  [EventTypes.USER_MESSAGE]: (event) => {
    const messageItem = createSessionItemElement(
      MessageRole.USER,
      MD(getText(event.message))
    );
    sessionMessagesContainer.appendChild(messageItem);
  },

  [EventTypes.RESPONSE_START]: () => state.isAgentRunning.next(true),

  [EventTypes.REASONING_DELTA]: (event) => {
    startAssistantMessage();
    currentMessageReasoning?.next(value => value + event.part.thinking);
  },

  [EventTypes.TEXT_DELTA]: (event) => {
    startAssistantMessage();
    currentMessageContent?.next(value => value + event.part.text);
  },

  [EventTypes.TOOL_CALL]: (event) => {
    endAssistantMessage();
    const toolCallItem = createToolCallItem({
      role: MessageRole.ASSISTANT,
      tool_calls: [event.part],
    });
    sessionMessagesContainer.appendChild(toolCallItem);
  },

  [EventTypes.TOOL_RESULT]: (event) => {
    endAssistantMessage();
    const toolResultItem = createToolCallResult(event.message);
    sessionMessagesContainer.appendChild(toolResultItem);
  },

  [EventTypes.RESPONSE_END]: (event) => {
    if (currentMessageElement && event.message.usage) {
      currentMessageElement.appendChild(createUsageBlock(event.message.usage));
    }
    state.isAgentRunning.next(false);
  },

  [EventTypes.ERROR]: () => state.isAgentRunning.next(false),
};

let oneventhooks = [
  eventHandlers,
  {
    [EventTypes.RESPONSE_END]: (event) => {
      console.log("UPDATE USAGE", event, event.message.usage)
    }
  }
]


const handleAgentEvent = (event) => {
  oneventhooks.forEach(handler => {
    const handle = handler[event.type];
    handle?.(event);
  })
};

export const renderSessionHistory = (messages: any[]) => {
  // Preserve the prompt box while clearing message history.
  const promptBox = sessionMessagesContainer.querySelector('.prompt-box');
  sessionMessagesContainer.innerHTML = '';
  if (promptBox) {
    sessionMessagesContainer.appendChild(promptBox);
  }

  currentMessageElement = undefined;
  currentMessageContent = undefined;
  currentMessageReasoning = undefined;

  for (const message of messages) {
    const item = renderSessionItem(message, state.renderingStrategy.value());
    if (item) {
      sessionMessagesContainer.appendChild(item);
    }
  }
};

window.electronAPI.onAgentEvent((piEvent) => {
  const event = mapPiSdkEvent(piEvent);
  if (event) {
    handleAgentEvent(event);
  }
});

state.isAgentRunning.subscribe(value => value ? null : endAssistantMessage());

state.isCwdModalOpen.subscribe((open) => {
  if (open) {
    const cwdEditor = getCwdEditor();
    cwdEditor?.focus();
    cwdEditor?.dispatch({
      changes: {
        from: 0, to: cwdEditor.state.doc.length,
        insert: state.currentCwd.value() || DEFAULT_CWD
      },
    });
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.isCwdModalOpen.value()) {
    state.isCwdModalOpen.next(false);
  }
});

// ===============================
// UI COMPONENT CREATORS
// ===============================
// ===============================
// SESSION RENDERER CREATION
// ===============================
const sessionMessagesContainer = dom('.session-messages-container')
const sessionRenderer = dom('.session-renderer', sessionMessagesContainer);
let promptBox = null;

const renderSession = () => {
  sessionMessagesContainer.innerHTML = '';
  sessionRenderer.innerHTML = '';
  sessionRenderer.appendChild(sessionMessagesContainer);
  sessionMessagesContainer.appendChild(promptBox);
};

const createSessionRenderer = () => {
  const inputAreaElement = dom(['div.prompt-editor']);
  const cwdEditorMount = dom(['div.cwd-editor']);
  const controlsRow = dom(['div.prompt-controls',
    createCwdPicker(),
    createModelDropdown(),
    createThinkingToggle(),
    createAgentRunningIndicator(),
  ]);
  promptBox = dom(['div.prompt-box', inputAreaElement, controlsRow]);

  createPromptEditor(inputAreaElement);
  createCwdEditor(cwdEditorMount);

  document.body.appendChild(createCwdModal(cwdEditorMount));

  Vim.defineEx("write", "w", async () => {
    setTimeout(async () => {
      const promptEditor = getPromptEditor();
      // if (!promptEditor?.hasFocus) return;

      const prompt = promptEditor.state.doc.toString().trim();
			
			// TODO: should send steer
      if (!prompt || state.isAgentRunning.value()) return;

      promptEditor.dispatch({ changes: { from: 0, to: promptEditor.state.doc.length, insert: '' } });
      state.isAgentRunning.next(true);

      const userMessage = createUserMessage(prompt);
      handleAgentEvent(createEvent(EventTypes.USER_MESSAGE, { message: userMessage }));

      if (!state.currentSessionPath.value()) {
        const { path } = await window.electronAPI.createSession({
          cwd: state.currentCwd.value(),
          name: 'untitled',
        });
        state.currentSessionPath.next(path);
        renderSessionHistory([]);
      }

      await window.electronAPI.prompt(prompt);
    }, 10)
  });

  sessionMessagesContainer.appendChild(promptBox);
  return sessionRenderer;
};

export { createSessionRenderer };
