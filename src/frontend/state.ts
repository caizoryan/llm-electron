import { reactive } from "./lib/chowk.js";

// ===============================
// STATE MANAGEMENT
// ===============================
export const DEFAULT_CWD = '/Users/aaryan/';

export const state = {
  currentSessionPath: reactive(''),
  parsedSession: '',
  isAgentRunning: reactive(false),
  isCwdModalOpen: reactive(false),
  currentCwd: reactive(DEFAULT_CWD),
  currentModel: reactive({ provider: '', id: '', name: '' }),
  thinkingMode: reactive('low'),
  renderingStrategy: reactive('MD'),
  availableModels: reactive([]),
};
