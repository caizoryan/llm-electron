import { dom } from './lib/dom.js';
import { memo } from './lib/chowk.js';
import { state, DEFAULT_CWD } from './state.js';

const THINKING_STATES = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

export const createStrategyControls = () => {
  return dom(['.buttons',
    ['button', { onclick: () => state.renderingStrategy.next('MD') }, 'MD'],
    ['button', { onclick: () => state.renderingStrategy.next('RAW') }, 'RAW'],
  ]);
};

export const createModelDropdown = () => {
  return dom(['select.model-select',
    {
      onchange: (e: Event) => {
        const target = e.target as HTMLSelectElement;
        const value = target.value;
        const [provider, id] = value.split('/', 2);
        const model = state.availableModels.value().find((m: any) => m.provider === provider && m.id === id);
        if (!model) return;
        state.currentModel.next(model);
				console.log("Chaning current model", model)
        if (state.currentSessionPath.value()) {
					console.log("NO SERIOUSELY WTF?", model)
          window.electronAPI.setModel(model).catch((err: any) => console.error('Failed to set model:', err));
        }
      }
    },
    memo(() => {
      const current = state.currentModel.value();
      return state.availableModels.value().map((m: any) => {
        const value = `${m.provider}/${m.id}`;
        const selected = current.provider === m.provider && current.id === m.id;
        return ['option', { value, selected }, m.name ?? m.id];
      });
    }, [state.availableModels, state.currentModel])
  ]);
};

export const createThinkingToggle = () => {
  return dom(['button.small',
    {
      onclick: () => {
        const current = state.thinkingMode.value();
        const nextIndex = (THINKING_STATES.indexOf(current) + 1) % THINKING_STATES.length;
        const next = THINKING_STATES[nextIndex];
        state.thinkingMode.next(next);
        if (state.currentSessionPath.value()) {
          window.electronAPI.setThinkingLevel(next).catch((err: any) => console.error('Failed to set thinking level:', err));
        }
      }
    },
    memo(() => `Think: ${state.thinkingMode.value()}`, [state.thinkingMode])
  ]);
};

export const createCwdPicker = () => {
  return dom(['button.cwd-picker.small',
    {
      onclick: () => state.isCwdModalOpen.next(true),
      title: 'Change working directory',
    },
    memo(() => state.currentCwd.value(), [state.currentSessionPath, state.currentCwd]),
  ]);
};

export const createCwdModal = (editorMount: HTMLElement) => {
  return dom(['div.modal-overlay',
    {
      hide: memo(() => !state.isCwdModalOpen.value(), [state.isCwdModalOpen]),
      onclick: (e: MouseEvent) => {
        if (e.target === e.currentTarget) state.isCwdModalOpen.next(false);
      },
    },
    ['div.modal',
      ['p', 'Set working directory (:w to save)'],
      editorMount,
    ]
  ]);
};

export const createAgentRunningIndicator = () => {
  const indicator = dom(['span.agent-running-indicator']);

  state.isAgentRunning.subscribe((running: boolean) => {
    indicator.classList.toggle('active', running);
  });

  return indicator;
};
