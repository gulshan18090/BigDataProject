
export enum DataType {
  STRING = 'STRING',
  NUMBER = 'NUMBER',
  DATE = 'DATE',
  TIMESTAMP = 'TIMESTAMP',
  BOOLEAN = 'BOOLEAN',
  UNKNOWN = 'UNKNOWN'
}

export interface ColumnDef {
  id: string;
  name: string;
  type: DataType;
  tableName: string; // Needed to distinguish duplicate col names in sources
  sampleValues: string[]; // First 3-5 values for preview
  stats?: {
    uniqueCount: number;
    nullCount: number;
  };
  embedding?: number[]; // Vector for RAG persistence
}

export interface TableDef {
  id: string;
  name: string;
  columns: ColumnDef[];
  type: 'SOURCE' | 'TARGET';
  primaryKey?: string[]; // Array of column names that form the PK
  rowCount?: number;
  file?: File; // Reference to original file for Deep Scans
  sampleEntities?: string[]; // Snapshot of unique PK values for Skeleton Graph
}

export interface Transformation {
  type: 'direct' | 'unit_conversion' | 'custom';
  expression?: string; // e.g., "* 14.5" or "UPPER()"
  description?: string;
}

export type MappingAlgorithm = 'USER' | 'VALENTINA' | 'COMA' | 'DUMAS' | 'EMBDI' | 'GEMINI' | 'VOTING' | 'PIPELINE' | 'ENTERPRISE';

export interface Mapping {
  id: string;
  sourceColumnId: string;
  targetColumnId: string;
  transformation: Transformation;
  confidence: number; // 0 to 1
  isConfirmed: boolean;
  algorithm: MappingAlgorithm;
  reasons?: string[]; // Explanation for the match
}

// For the visualizer
export interface Point {
  x: number;
  y: number;
}

// For Save/Load functionality
export interface AtelierProject {
  version: string;
  timestamp: string;
  sourceTables: TableDef[];
  targetTable: TableDef | null;
  mappings: Mapping[];
  columnNotes?: Record<string, string>; // Persist user notes
}

// --- Knowledge Graph Types (Ontology) ---

export interface GraphNode {
    id: string;
    label: string;
    group: 'FILE' | 'COLUMN' | 'CONCEPT' | 'ENTITY';
    embedding?: number[]; // Vector for RAG
    properties?: any;
    x?: number;
    y?: number;
    vx?: number;
    vy?: number;
}

export interface GraphLink {
    source: string | GraphNode;
    target: string | GraphNode;
    type: 'CONTAINS' | 'MAPS_TO' | 'HAS_ENTITY_KEY' | 'HAS_ENTITY';
    value?: number; // Confidence or weight
}

export interface GraphData {
    nodes: GraphNode[];
    links: GraphLink[];
}
