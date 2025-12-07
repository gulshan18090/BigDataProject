/**
 * Pipeline Lineage Service
 * 
 * Tracks execution lineage and saves it back to the Knowledge Graph.
 * This creates a complete audit trail of:
 * - Which source tables were used
 * - What transformations were applied
 * - What validations were run
 * - When the pipeline executed
 * - What the output was
 */

import { DeclarativePipelineSpec, ColumnTransform } from './declarativePipeline';
import { 
  EnhancedKnowledgeGraph, 
  EnhancedGraphNode, 
  EnhancedGraphEdge,
  RelationshipType,
  NodeType 
} from './enterpriseKnowledgeGraph';

// ============================================================================
// TYPES
// ============================================================================

/**
 * Execution lineage record
 */
export interface ExecutionLineage {
  // Identification
  executionId: string;
  pipelineId: string;
  pipelineName: string;
  
  // Timing
  startedAt: string;
  completedAt: string;
  durationMs: number;
  
  // Execution context
  executionMode: 'preview' | 'full' | 'dry_run';
  executionEngine: 'spark' | 'duckdb' | 'local';
  
  // Data lineage
  sourceTables: SourceTableLineage[];
  targetTable: TargetTableLineage;
  columnLineage: ColumnLineageRecord[];
  
  // Results
  rowsRead: number;
  rowsWritten: number;
  validationsPassed: number;
  validationsFailed: number;
  
  // Quality
  qualityMetrics: QualityMetrics;
  
  // Errors/Warnings
  errors: string[];
  warnings: string[];
  
  // Status
  status: 'success' | 'partial' | 'failed';
}

/**
 * Source table lineage
 */
export interface SourceTableLineage {
  tableId: string;
  tableName: string;
  filePath?: string;
  rowCount: number;
  columnsUsed: string[];
  tableOntology?: string;
  grain?: string;
}

/**
 * Target table lineage
 */
export interface TargetTableLineage {
  tableName: string;
  schemaId: string;
  rowCount: number;
  columnsPopulated: string[];
  tableOntology: string;
  grain: string;
  outputPath?: string;
}

/**
 * Column-level lineage
 */
export interface ColumnLineageRecord {
  targetColumn: string;
  sourceTable: string;
  sourceColumn: string;
  
  // Transformation details
  transformationType: string;
  conceptId?: string;
  conceptName?: string;
  unitConversion?: {
    from: string;
    to: string;
    factor?: number;
  };
  
  // Metadata
  confidence: number;
  derivedFrom: string;
}

/**
 * Quality metrics from execution
 */
export interface QualityMetrics {
  completeness: number;       // % of non-null values
  validity: number;           // % passing validations
  accuracy: number;           // Estimated accuracy
  consistency: number;        // Cross-table consistency
  overallScore: number;
}

// ============================================================================
// LINEAGE BUILDER
// ============================================================================

/**
 * Build execution lineage from pipeline spec and execution results
 */
export function buildExecutionLineage(
  spec: DeclarativePipelineSpec,
  executionResult: {
    success: boolean;
    rowCount: number;
    columns: string[];
    validationResults: { passed: boolean; column: string; rule: string }[];
    executionTimeMs: number;
    warnings: string[];
    errors: string[];
  },
  options: {
    executionMode: 'preview' | 'full' | 'dry_run';
    executionEngine: 'spark' | 'duckdb' | 'local';
  }
): ExecutionLineage {
  const now = new Date();
  const startedAt = new Date(now.getTime() - executionResult.executionTimeMs);
  
  // Build source table lineage
  const sourceTables: SourceTableLineage[] = spec.sourceTables.map(source => {
    const columnsUsed = spec.transformations
      .filter(t => t.sourceTable === source.name)
      .map(t => t.sourceColumn);
    
    return {
      tableId: source.id,
      tableName: source.name,
      filePath: source.path,
      rowCount: source.rowCountEstimate || 0,
      columnsUsed: [...new Set(columnsUsed)],
      tableOntology: source.tableOntology,
      grain: source.grain,
    };
  });
  
  // Build target table lineage
  const targetTable: TargetTableLineage = {
    tableName: spec.targetTable,
    schemaId: spec.targetSchema,
    rowCount: executionResult.rowCount,
    columnsPopulated: executionResult.columns,
    tableOntology: spec.tableOntology,
    grain: spec.grain,
  };
  
  // Build column lineage
  const columnLineage: ColumnLineageRecord[] = spec.transformations.map(t => ({
    targetColumn: t.targetColumn,
    sourceTable: t.sourceTable,
    sourceColumn: t.sourceColumn,
    transformationType: t.logic,
    conceptId: t.conceptId,
    conceptName: t.conceptName,
    unitConversion: t.unitConversion ? {
      from: t.unitConversion.from,
      to: t.unitConversion.to,
      factor: t.unitConversion.factor,
    } : undefined,
    confidence: t.confidence,
    derivedFrom: t.derivedFrom,
  }));
  
  // Calculate validation stats
  const validationsPassed = executionResult.validationResults.filter(v => v.passed).length;
  const validationsFailed = executionResult.validationResults.filter(v => !v.passed).length;
  
  // Calculate quality metrics
  const qualityMetrics: QualityMetrics = {
    completeness: calculateCompleteness(spec, executionResult),
    validity: validationsPassed / Math.max(1, executionResult.validationResults.length),
    accuracy: calculateAccuracy(spec, executionResult),
    consistency: calculateConsistency(spec, executionResult),
    overallScore: 0,
  };
  qualityMetrics.overallScore = (
    qualityMetrics.completeness * 0.3 +
    qualityMetrics.validity * 0.3 +
    qualityMetrics.accuracy * 0.2 +
    qualityMetrics.consistency * 0.2
  );
  
  return {
    executionId: `exec_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    pipelineId: spec.id,
    pipelineName: spec.name,
    
    startedAt: startedAt.toISOString(),
    completedAt: now.toISOString(),
    durationMs: executionResult.executionTimeMs,
    
    executionMode: options.executionMode,
    executionEngine: options.executionEngine,
    
    sourceTables,
    targetTable,
    columnLineage,
    
    rowsRead: sourceTables.reduce((sum, t) => sum + t.rowCount, 0),
    rowsWritten: executionResult.rowCount,
    validationsPassed,
    validationsFailed,
    
    qualityMetrics,
    
    errors: executionResult.errors,
    warnings: executionResult.warnings,
    
    status: executionResult.success 
      ? (validationsFailed > 0 ? 'partial' : 'success')
      : 'failed',
  };
}

/**
 * Calculate completeness metric
 */
function calculateCompleteness(
  spec: DeclarativePipelineSpec,
  result: { rowCount: number; columns: string[] }
): number {
  // Simple heuristic: all expected columns present = 100%
  const expectedCols = spec.transformations.map(t => t.targetColumn);
  const presentCols = result.columns;
  
  const present = expectedCols.filter(c => presentCols.includes(c)).length;
  return expectedCols.length > 0 ? present / expectedCols.length : 1;
}

/**
 * Calculate accuracy metric (based on concept-aware transforms)
 */
function calculateAccuracy(
  spec: DeclarativePipelineSpec,
  result: any
): number {
  // Estimate based on:
  // - % of transforms with concept alignment
  // - % of unit conversions applied
  const transforms = spec.transformations;
  
  const withConcept = transforms.filter(t => t.conceptId).length;
  const withUnitConversion = transforms.filter(t => t.unitConversion).length;
  const highConfidence = transforms.filter(t => t.confidence > 0.8).length;
  
  const conceptScore = transforms.length > 0 ? withConcept / transforms.length : 0;
  const confidenceScore = transforms.length > 0 ? highConfidence / transforms.length : 0;
  
  return (conceptScore * 0.5 + confidenceScore * 0.5);
}

/**
 * Calculate consistency metric
 */
function calculateConsistency(
  spec: DeclarativePipelineSpec,
  result: any
): number {
  // Based on:
  // - Grain consistency (source grain → target grain is valid path)
  // - Table ontology consistency
  const agg = spec.aggregation;
  
  if (!agg) {
    // No aggregation needed = consistent
    return 1.0;
  }
  
  // Check if grain transformation is valid
  const validGrainPaths: Record<string, string[]> = {
    'Daily': ['Monthly', 'Daily'],
    'Monthly': ['Monthly'],
    'Test': ['Monthly', 'Test'],
    'Event': ['Monthly', 'Event'],
    'Static': ['Static'],
  };
  
  const sourceGrain = agg.sourceGrain;
  const targetGrain = agg.targetGrain;
  
  const validTargets = validGrainPaths[sourceGrain] || [];
  return validTargets.includes(targetGrain) ? 1.0 : 0.5;
}

// ============================================================================
// KNOWLEDGE GRAPH INTEGRATION
// ============================================================================

/**
 * Add execution lineage to Knowledge Graph
 * Creates nodes and edges representing the pipeline execution
 */
export function addLineageToKnowledgeGraph(
  kg: EnhancedKnowledgeGraph,
  lineage: ExecutionLineage
): EnhancedKnowledgeGraph {
  const newNodes: EnhancedGraphNode[] = [];
  const newEdges: EnhancedGraphEdge[] = [];
  
  // Create execution node
  const executionNode: EnhancedGraphNode = {
    id: `execution_${lineage.executionId}`,
    name: `pipeline_${lineage.pipelineId}`,
    displayName: `Pipeline: ${lineage.pipelineName}`,
    type: 'table' as NodeType, // Using 'table' as closest type; could add 'execution' type
    childIds: [],
    hierarchyLevel: 0,
    hierarchyPath: [],
    qualityScore: lineage.qualityMetrics.overallScore,
    completeness: 1.0,
    description: `Execution ${lineage.executionId} at ${lineage.startedAt}`,
  };
  newNodes.push(executionNode);
  
  // Create DERIVED_FROM edges from execution to source tables
  for (const source of lineage.sourceTables) {
    const sourceNodeId = kg.nodes.find(n => 
      n.type === 'table' && n.name.toLowerCase() === source.tableName.toLowerCase()
    )?.id;
    
    if (sourceNodeId) {
      newEdges.push({
        id: `edge_lineage_${lineage.executionId}_${source.tableId}`,
        source: executionNode.id,
        target: sourceNodeId,
        relationshipType: 'DERIVED_FROM' as RelationshipType,
        cardinality: '1:N' as const,
        confidence: 1.0,
        detectedBy: ['LINEAGE'],
        isUserConfirmed: false,
        createdAt: new Date(),
      });
    }
  }
  
  // Create CONTAINS edge from execution to target
  const targetNodeId = kg.nodes.find(n => 
    n.type === 'table' && n.name.toLowerCase() === lineage.targetTable.tableName.toLowerCase()
  )?.id;
  
  if (targetNodeId) {
    newEdges.push({
      id: `edge_lineage_${lineage.executionId}_target`,
      source: executionNode.id,
      target: targetNodeId,
      relationshipType: 'CONTAINS' as RelationshipType,
      cardinality: '1:1' as const,
      confidence: 1.0,
      detectedBy: ['LINEAGE'],
      isUserConfirmed: false,
      createdAt: new Date(),
    });
  }
  
  // Create column-level lineage edges
  for (const colLineage of lineage.columnLineage) {
    // Find source column node
    const sourceColNode = kg.nodes.find(n => 
      n.type === 'column' && 
      n.name === colLineage.sourceColumn
    );
    
    // Find target column node (if exists in KG)
    const targetColNode = kg.nodes.find(n => 
      n.type === 'column' && 
      n.name === colLineage.targetColumn
    );
    
    if (sourceColNode && targetColNode) {
      newEdges.push({
        id: `edge_col_lineage_${lineage.executionId}_${colLineage.sourceColumn}_${colLineage.targetColumn}`,
        source: targetColNode.id,
        target: sourceColNode.id,
        relationshipType: 'DERIVED_FROM' as RelationshipType,
        cardinality: '1:1' as const,
        confidence: colLineage.confidence,
        transformation: colLineage.transformationType,
        detectedBy: ['LINEAGE'],
        isUserConfirmed: false,
        createdAt: new Date(),
      });
    }
  }
  
  // Return updated KG
  return {
    ...kg,
    nodes: [...kg.nodes, ...newNodes],
    edges: [...kg.edges, ...newEdges],
  };
}

// ============================================================================
// LINEAGE QUERY
// ============================================================================

/**
 * Get lineage for a specific column (upstream sources)
 */
export function getColumnUpstreamLineage(
  kg: EnhancedKnowledgeGraph,
  columnName: string
): { sources: string[]; transformations: string[]; path: string[] } {
  const result = {
    sources: [] as string[],
    transformations: [] as string[],
    path: [] as string[],
  };
  
  // Find column node
  const columnNode = kg.nodes.find(n => 
    n.type === 'column' && n.name === columnName
  );
  
  if (!columnNode) return result;
  
  // Traverse DERIVED_FROM edges backwards
  const visited = new Set<string>();
  const queue = [columnNode.id];
  
  while (queue.length > 0) {
    const currentId = queue.shift()!;
    if (visited.has(currentId)) continue;
    visited.add(currentId);
    
    const currentNode = kg.nodes.find(n => n.id === currentId);
    if (currentNode) {
      result.path.push(currentNode.name);
    }
    
    // Find all DERIVED_FROM edges pointing from this node
    const upstreamEdges = kg.edges.filter(e => 
      e.source === currentId && e.relationshipType === 'DERIVED_FROM'
    );
    
    for (const edge of upstreamEdges) {
      const sourceNode = kg.nodes.find(n => n.id === edge.target);
      
      if (sourceNode) {
        if (sourceNode.type === 'column') {
          result.sources.push(`${sourceNode.description || 'unknown'}.${sourceNode.name}`);
          queue.push(sourceNode.id);
        }
        
        if (edge.transformation) {
          result.transformations.push(edge.transformation);
        }
      }
    }
  }
  
  return result;
}

/**
 * Get lineage for a specific table (downstream dependencies)
 */
export function getTableDownstreamLineage(
  kg: EnhancedKnowledgeGraph,
  tableName: string
): { dependents: string[]; executions: string[] } {
  const result = {
    dependents: [] as string[],
    executions: [] as string[],
  };
  
  // Find table node
  const tableNode = kg.nodes.find(n => 
    n.type === 'table' && n.name.toLowerCase() === tableName.toLowerCase()
  );
  
  if (!tableNode) return result;
  
  // Find all edges where this table is a source (DERIVED_FROM)
  const downstreamEdges = kg.edges.filter(e => 
    e.target === tableNode.id && e.relationshipType === 'DERIVED_FROM'
  );
  
  for (const edge of downstreamEdges) {
    const dependentNode = kg.nodes.find(n => n.id === edge.source);
    
    if (dependentNode) {
      if (dependentNode.id.startsWith('execution_')) {
        result.executions.push(dependentNode.id.replace('execution_', ''));
      } else {
        result.dependents.push(dependentNode.name);
      }
    }
  }
  
  return result;
}

// ============================================================================
// LINEAGE STORAGE
// ============================================================================

/**
 * Serialize lineage to JSON for storage
 */
export function serializeLineage(lineage: ExecutionLineage): string {
  return JSON.stringify(lineage, null, 2);
}

/**
 * Deserialize lineage from JSON
 */
export function deserializeLineage(json: string): ExecutionLineage {
  return JSON.parse(json) as ExecutionLineage;
}

/**
 * Lineage storage interface
 */
export interface LineageStore {
  save(lineage: ExecutionLineage): Promise<void>;
  get(executionId: string): Promise<ExecutionLineage | null>;
  list(pipelineId?: string): Promise<ExecutionLineage[]>;
  getLatest(pipelineId: string): Promise<ExecutionLineage | null>;
}

/**
 * In-memory lineage store (for development/testing)
 */
export class InMemoryLineageStore implements LineageStore {
  private lineages: Map<string, ExecutionLineage> = new Map();
  
  async save(lineage: ExecutionLineage): Promise<void> {
    this.lineages.set(lineage.executionId, lineage);
  }
  
  async get(executionId: string): Promise<ExecutionLineage | null> {
    return this.lineages.get(executionId) || null;
  }
  
  async list(pipelineId?: string): Promise<ExecutionLineage[]> {
    const all = Array.from(this.lineages.values());
    if (pipelineId) {
      return all.filter(l => l.pipelineId === pipelineId);
    }
    return all;
  }
  
  async getLatest(pipelineId: string): Promise<ExecutionLineage | null> {
    const pipelineLineages = await this.list(pipelineId);
    if (pipelineLineages.length === 0) return null;
    
    return pipelineLineages.sort((a, b) => 
      new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime()
    )[0];
  }
}

// Export default store
export const lineageStore = new InMemoryLineageStore();
