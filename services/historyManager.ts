/**
 * History Manager with Undo/Redo Capability
 * Generic state management with full undo/redo support
 */

export interface HistoryEntry<T> {
  state: T;
  timestamp: string;
  action: string;
  metadata?: Record<string, any>;
}

export interface HistoryState<T> {
  past: HistoryEntry<T>[];
  present: HistoryEntry<T>;
  future: HistoryEntry<T>[];
}

export class HistoryManager<T> {
  private state: HistoryState<T>;
  private maxHistory: number;
  private listeners: ((state: HistoryState<T>) => void)[] = [];
  
  constructor(initialState: T, action: string = 'Initial state', maxHistory: number = 50) {
    this.maxHistory = maxHistory;
    this.state = {
      past: [],
      present: {
        state: this.deepClone(initialState),
        timestamp: new Date().toISOString(),
        action
      },
      future: []
    };
  }
  
  /**
   * Get current state
   */
  get current(): T {
    return this.state.present.state;
  }
  
  /**
   * Get current action name
   */
  get currentAction(): string {
    return this.state.present.action;
  }
  
  /**
   * Check if undo is available
   */
  get canUndo(): boolean {
    return this.state.past.length > 0;
  }
  
  /**
   * Check if redo is available
   */
  get canRedo(): boolean {
    return this.state.future.length > 0;
  }
  
  /**
   * Get undo stack size
   */
  get undoCount(): number {
    return this.state.past.length;
  }
  
  /**
   * Get redo stack size
   */
  get redoCount(): number {
    return this.state.future.length;
  }
  
  /**
   * Push a new state
   */
  push(newState: T, action: string, metadata?: Record<string, any>): void {
    // Add current state to past
    const pastEntries = [...this.state.past, this.state.present];
    
    // Limit history size
    while (pastEntries.length > this.maxHistory) {
      pastEntries.shift();
    }
    
    this.state = {
      past: pastEntries,
      present: {
        state: this.deepClone(newState),
        timestamp: new Date().toISOString(),
        action,
        metadata
      },
      future: [] // Clear redo stack on new action
    };
    
    this.notifyListeners();
  }
  
  /**
   * Undo last action
   */
  undo(): T | null {
    if (!this.canUndo) return null;
    
    const previous = this.state.past[this.state.past.length - 1];
    const newPast = this.state.past.slice(0, -1);
    
    this.state = {
      past: newPast,
      present: previous,
      future: [this.state.present, ...this.state.future]
    };
    
    this.notifyListeners();
    return this.state.present.state;
  }
  
  /**
   * Redo previously undone action
   */
  redo(): T | null {
    if (!this.canRedo) return null;
    
    const next = this.state.future[0];
    const newFuture = this.state.future.slice(1);
    
    this.state = {
      past: [...this.state.past, this.state.present],
      present: next,
      future: newFuture
    };
    
    this.notifyListeners();
    return this.state.present.state;
  }
  
  /**
   * Get history list
   */
  getHistory(): { action: string; timestamp: string; isCurrent: boolean }[] {
    const history = [
      ...this.state.past.map(entry => ({
        action: entry.action,
        timestamp: entry.timestamp,
        isCurrent: false
      })),
      {
        action: this.state.present.action,
        timestamp: this.state.present.timestamp,
        isCurrent: true
      }
    ];
    
    return history;
  }
  
  /**
   * Jump to a specific point in history
   */
  jumpTo(index: number): T | null {
    const totalHistory = this.state.past.length;
    
    if (index < 0 || index > totalHistory) return null;
    
    if (index === totalHistory) {
      // Already at this point
      return this.state.present.state;
    }
    
    // Calculate how many undos needed
    const undosNeeded = totalHistory - index;
    
    let result: T | null = null;
    for (let i = 0; i < undosNeeded; i++) {
      result = this.undo();
    }
    
    return result;
  }
  
  /**
   * Clear all history
   */
  clearHistory(): void {
    this.state = {
      past: [],
      present: this.state.present,
      future: []
    };
    this.notifyListeners();
  }
  
  /**
   * Reset to initial state
   */
  reset(initialState: T, action: string = 'Reset'): void {
    this.state = {
      past: [],
      present: {
        state: this.deepClone(initialState),
        timestamp: new Date().toISOString(),
        action
      },
      future: []
    };
    this.notifyListeners();
  }
  
  /**
   * Subscribe to state changes
   */
  subscribe(listener: (state: HistoryState<T>) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }
  
  /**
   * Export state for persistence
   */
  export(): HistoryState<T> {
    return this.deepClone(this.state);
  }
  
  /**
   * Import state from persistence
   */
  import(state: HistoryState<T>): void {
    this.state = this.deepClone(state);
    this.notifyListeners();
  }
  
  // Private methods
  
  private deepClone<U>(obj: U): U {
    return JSON.parse(JSON.stringify(obj));
  }
  
  private notifyListeners(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}

/**
 * Pipeline State for undo/redo
 */
export interface PipelineState {
  sources: { name: string; columns: string[] }[];
  joins: {
    leftTable: string;
    rightTable: string;
    conditions: { leftColumn: string; rightColumn: string }[];
    joinType: string;
  }[];
  transformations: {
    type: string;
    sourceColumn?: string;
    targetColumn?: string;
    expression?: string;
  }[];
  mappings: Record<string, string>;
}

/**
 * Create a pipeline history manager
 */
export function createPipelineHistoryManager(initialState?: PipelineState): HistoryManager<PipelineState> {
  const defaultState: PipelineState = {
    sources: [],
    joins: [],
    transformations: [],
    mappings: {}
  };
  
  return new HistoryManager<PipelineState>(
    initialState || defaultState,
    'Initialize pipeline'
  );
}

/**
 * React hook for history management (if using React)
 */
export function useHistory<T>(initialState: T, action: string = 'Initial state') {
  // This would be used with React's useState and useCallback
  // For now, just return the manager instance
  return new HistoryManager<T>(initialState, action);
}
