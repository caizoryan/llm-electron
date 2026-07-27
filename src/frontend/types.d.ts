export {};

declare global {
  interface Window {
    electronAPI: {
      // Filesystem methods
      readFile: (args: [string]) => Promise<{ success: boolean; content?: string; error?: string }>;
      writeFile: (args: [string, string]) => Promise<{ success: boolean; error?: string }>;
      appendFile: (args: [string, string]) => Promise<{ success: boolean; error?: string }>;
      readFirstNLines: (args: [string, number]) => Promise<{ success: boolean; lines?: string[]; error?: string }>;
      listFiles: (args: [string]) => Promise<{ success: boolean; files?: string; error?: string }>;

      // Agent bridge methods
      getAvailableModels: () => Promise<any[]>;
      createSession: (args: { cwd: string; name?: string }) => Promise<{
        path?: string;
        id: string;
        name?: string;
        modelFallbackMessage?: string;
      }>;
      openSession: (path: string) => Promise<{
        path?: string;
        id: string;
        name?: string;
        cwd: string;
        modelFallbackMessage?: string;
      }>;
      continueRecentSession: (cwd: string) => Promise<{
        path?: string;
        id: string;
        name?: string;
        cwd: string;
        modelFallbackMessage?: string;
      }>;
      listSessions: (cwd: string) => Promise<any[]>;
      prompt: (text: string) => Promise<void>;
      setModel: (args: { provider: string; id: string }) => Promise<void>;
      setThinkingLevel: (level: string) => Promise<void>;
      abort: () => Promise<void>;
      onAgentEvent: (callback: (event: any) => void) => void;
    };
  }
}
